// Sago UI - Live Isolated Audio Sync Bridge for macOS (CoreAudio Process Tap, macOS 14.2+)
// Protocol-compatible with Windows audio-sync.ps1 and Linux audio-sync-linux.py (v3) on 127.0.0.1:29771.
// Zero third-party dependencies: native CoreAudio Process Tap + Swift radix-2 FFT + BSD sockets.

import AppKit
import CoreAudio
import CryptoKit
import Darwin
import Foundation
import os

// Dynamically bind libproc's proc_pidpath without requiring an Objective-C bridging header.
@_silgen_name("proc_pidpath")
private func sagoProcPidPath(
    _ pid: pid_t,
    _ buffer: UnsafeMutablePointer<CChar>,
    _ bufferSize: UInt32
) -> Int32

private let FFT_SIZE = 1024
private let HALF_FFT = FFT_SIZE / 2
private let BAND_COUNT = 16
private let WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
private let POSIX_LOCALE = Locale(identifier: "en_US_POSIX")
private let MAX_PROC_PATH_LEN = 4096

@inline(__always)
private func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double {
    return v < lo ? lo : (v > hi ? hi : v)
}

@inline(__always)
private func clampInt(_ v: Int, _ lo: Int, _ hi: Int) -> Int {
    return v < lo ? lo : (v > hi ? hi : v)
}

@inline(__always)
private func fmt(_ value: Double, _ decimals: Int) -> String {
    switch decimals {
    case 1: return String(format: "%.1f", locale: POSIX_LOCALE, value)
    case 2: return String(format: "%.2f", locale: POSIX_LOCALE, value)
    case 3: return String(format: "%.3f", locale: POSIX_LOCALE, value)
    case 4: return String(format: "%.4f", locale: POSIX_LOCALE, value)
    default: return String(format: "%.3f", locale: POSIX_LOCALE, value)
    }
}

private func isAllowedOrigin(_ origin: String) -> Bool {
    if origin.isEmpty { return true }
    let o = origin.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if o == "null" { return true }
    let allowedPrefixes = [
        "https://xpui.app.spotify.com",
        "https://open.spotify.com",
        "sp://",
        "app://",
        "file://",
        "http://127.0.0.1",
        "http://localhost",
        "https://127.0.0.1",
        "https://localhost",
    ]
    return allowedPrefixes.contains { o.hasPrefix($0) }
}

private func monotonicMs(since startNs: UInt64) -> Int64 {
    let nowNs = DispatchTime.now().uptimeNanoseconds
    if nowNs <= startNs { return 0 }
    return Int64((nowNs - startNs) / 1_000_000)
}

// =============================================================================
// Precomputed 1024-pt Radix-2 FFT + Asymmetric Hann Window (Zero per-frame alloc)
// =============================================================================

private final class Radix2FFT {
    struct Stage {
        let length: Int
        let half: Int
        let twRe: [Double]
        let twIm: [Double]
    }

    let bitRev: [Int]
    let stages: [Stage]
    let window: [Double]

    init(size: Int) {
        let bits = Int(round(log2(Double(size))))
        var br = [Int](repeating: 0, count: size)
        for i in 0..<size {
            var rev = 0
            var x = i
            for _ in 0..<bits {
                rev = (rev << 1) | (x & 1)
                x >>= 1
            }
            br[i] = rev
        }
        self.bitRev = br

        var st: [Stage] = []
        var length = 2
        while length <= size {
            let half = length >> 1
            let ang = -2.0 * Double.pi / Double(length)
            var twRe = [Double](repeating: 0.0, count: half)
            var twIm = [Double](repeating: 0.0, count: half)
            for k in 0..<half {
                twRe[k] = cos(ang * Double(k))
                twIm[k] = sin(ang * Double(k))
            }
            st.append(Stage(length: length, half: half, twRe: twRe, twIm: twIm))
            length <<= 1
        }
        self.stages = st

        var win = [Double](repeating: 0.0, count: size)
        for i in 0..<size {
            let x = Double(i) / Double(size - 1)
            let hann = 0.5 * (1.0 - cos(2.0 * Double.pi * x))
            win[i] = hann * (0.65 + 0.70 * x)
        }
        self.window = win
    }

    func transform(re: inout [Double], im: inout [Double]) {
        let n = bitRev.count
        for i in 0..<n {
            let j = bitRev[i]
            if i < j {
                let tr = re[i]; re[i] = re[j]; re[j] = tr
                let ti = im[i]; im[i] = im[j]; im[j] = ti
            }
        }
        for stage in stages {
            let length = stage.length
            let half = stage.half
            let twRe = stage.twRe
            let twIm = stage.twIm
            var i = 0
            while i < n {
                for k in 0..<half {
                    let u = i + k
                    let v = u + half
                    let wr = twRe[k]
                    let wi = twIm[k]
                    let rv = re[v]
                    let iv = im[v]
                    let vr = rv * wr - iv * wi
                    let vi = rv * wi + iv * wr
                    let ru = re[u]
                    let iu = im[u]
                    re[v] = ru - vr
                    im[v] = iu - vi
                    re[u] = ru + vr
                    im[u] = iu + vi
                }
                i += length
            }
        }
    }
}

// =============================================================================
// Lock-Guarded PCM Transfer Ring (Real-Time Audio Thread -> DSP Thread)
// =============================================================================

@available(macOS 13.0, *)
private final class PCMTransferRing: @unchecked Sendable {
    private let capacity = 16384 // Power of 2
    private var buffer: [Double]
    private var writeIdx = 0
    private var readIdx = 0
    private var count = 0
    private let lock = OSAllocatedUnfairLock()
    let dataReady = DispatchSemaphore(value: 0)

    init() {
        self.buffer = [Double](repeating: 0.0, count: 16384)
    }

    func reset() {
        lock.withLock {
            writeIdx = 0
            readIdx = 0
            count = 0
        }
    }

    // Called on CoreAudio real-time thread: zero allocations, constant-time copy.
    func push(monoSamples: UnsafePointer<Double>, count n: Int) {
        guard n > 0 else { return }
        lock.withLock {
            let mask = capacity - 1
            for i in 0..<n {
                buffer[writeIdx] = monoSamples[i]
                writeIdx = (writeIdx + 1) & mask
                if count < capacity {
                    count += 1
                } else {
                    readIdx = (readIdx + 1) & mask
                }
            }
        }
        dataReady.signal()
    }

    func pop(into dst: inout [Double], maxCount: Int) -> Int {
        return lock.withLock {
            let available = min(count, maxCount)
            let mask = capacity - 1
            for i in 0..<available {
                dst[i] = buffer[readIdx]
                readIdx = (readIdx + 1) & mask
            }
            count -= available
            return available
        }
    }
}

// =============================================================================
// CoreAudio Process Discovery Helpers (Spotify + Helper Subprocesses)
// =============================================================================

private func getProcessPath(pid: pid_t) -> String? {
    var buf = [CChar](repeating: 0, count: MAX_PROC_PATH_LEN)
    let len = buf.withUnsafeMutableBufferPointer { ptr -> Int32 in
        guard let base = ptr.baseAddress else { return 0 }
        return sagoProcPidPath(pid, base, UInt32(MAX_PROC_PATH_LEN))
    }
    guard len > 0 else { return nil }
    return String(cString: buf)
}

private func isSpotifyAppRunning() -> Bool {
    if !NSRunningApplication.runningApplications(withBundleIdentifier: "com.spotify.client").isEmpty {
        return true
    }
    if #available(macOS 14.2, *) {
        return !findSpotifyProcessObjectIDs().isEmpty
    }
    return false
}

@available(macOS 14.2, *)
private func getProcessBundleID(_ processObjectID: AudioObjectID) -> String? {
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioProcessPropertyBundleID,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var cfStr: Unmanaged<CFString>?
    var dataSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    let status = AudioObjectGetPropertyData(processObjectID, &addr, 0, nil, &dataSize, &cfStr)
    guard status == noErr, let unwrapped = cfStr else { return nil }
    return unwrapped.takeRetainedValue() as String
}

@available(macOS 14.2, *)
private func getProcessPID(_ processObjectID: AudioObjectID) -> pid_t? {
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioProcessPropertyPID,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var pid: pid_t = 0
    var dataSize = UInt32(MemoryLayout<pid_t>.size)
    let status = AudioObjectGetPropertyData(processObjectID, &addr, 0, nil, &dataSize, &pid)
    guard status == noErr, pid > 0 else { return nil }
    return pid
}

@available(macOS 14.2, *)
private func findSpotifyProcessObjectIDs() -> [AudioObjectID] {
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyProcessObjectList,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var dataSize: UInt32 = 0
    let systemObj = AudioObjectID(kAudioObjectSystemObject)
    guard AudioObjectGetPropertyDataSize(systemObj, &addr, 0, nil, &dataSize) == noErr, dataSize > 0 else {
        return []
    }
    let count = Int(dataSize) / MemoryLayout<AudioObjectID>.size
    var ids = [AudioObjectID](repeating: 0, count: count)
    guard AudioObjectGetPropertyData(systemObj, &addr, 0, nil, &dataSize, &ids) == noErr else {
        return []
    }

    var matches: [AudioObjectID] = []
    for objID in ids {
        if let bundleID = getProcessBundleID(objID)?.lowercased(),
           bundleID == "com.spotify.client" || bundleID.hasPrefix("com.spotify.client.") {
            matches.append(objID)
            continue
        }
        if let pid = getProcessPID(objID) {
            if let path = getProcessPath(pid: pid), path.contains("/Spotify.app/") {
                matches.append(objID)
                continue
            }
            if let app = NSRunningApplication(processIdentifier: pid),
               let appBundle = app.bundleIdentifier?.lowercased(),
               appBundle == "com.spotify.client" || appBundle.hasPrefix("com.spotify.client.") {
                matches.append(objID)
            }
        }
    }
    matches.sort()
    return matches
}

@available(macOS 14.2, *)
private func getSelfProcessObjectID() -> AudioObjectID? {
    var pid = getpid()
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var objID = AudioObjectID(kAudioObjectUnknown)
    var outSize = UInt32(MemoryLayout<AudioObjectID>.size)
    let inSize = UInt32(MemoryLayout<pid_t>.size)
    let status = AudioObjectGetPropertyData(
        AudioObjectID(kAudioObjectSystemObject),
        &addr,
        inSize,
        &pid,
        &outSize,
        &objID
    )
    if status == noErr, objID != AudioObjectID(kAudioObjectUnknown) {
        return objID
    }
    return nil
}

private func getDefaultOutputDeviceUID() -> String? {
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDefaultOutputDevice,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var deviceID = AudioObjectID(kAudioObjectUnknown)
    var size = UInt32(MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(
        AudioObjectID(kAudioObjectSystemObject),
        &addr,
        0,
        nil,
        &size,
        &deviceID
    ) == noErr, deviceID != AudioObjectID(kAudioObjectUnknown) else {
        return nil
    }

    var uidAddr = AudioObjectPropertyAddress(
        mSelector: kAudioDevicePropertyDeviceUID,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var cfUID: Unmanaged<CFString>?
    var uidSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(deviceID, &uidAddr, 0, nil, &uidSize, &cfUID) == noErr,
          let unwrapped = cfUID else {
        return nil
    }
    return unwrapped.takeRetainedValue() as String
}

// =============================================================================
// CoreAudio Process Tap Session (Isolated Spotify Capture)
// =============================================================================

@available(macOS 14.2, *)
private final class CoreAudioTapSession: @unchecked Sendable {
    private var tapID = AudioObjectID(kAudioObjectUnknown)
    private var aggregateDeviceID = AudioObjectID(kAudioObjectUnknown)
    private var ioProcID: AudioDeviceIOProcID?
    private let ioQueue = DispatchQueue(label: "com.sagoui.audiosync.io", qos: .userInteractive)
    private let ring: PCMTransferRing

    private(set) var sampleRate: Double = 48000.0
    private(set) var channels: Int = 2
    private var isFloat = true
    private var bitsPerChannel: UInt32 = 32
    private var isNonInterleaved = false

    // Scratch buffer used exclusively inside serial ioQueue callback (zero allocs per callback)
    private var scratchMono = [Double](repeating: 0.0, count: 4096)

    // Watchdog telemetry (protected by OSAllocatedUnfairLock)
    private let statsLock = OSAllocatedUnfairLock(initialState: (callbacks: UInt64(0), nonZero: UInt64(0)))

    init(ring: PCMTransferRing) {
        self.ring = ring
    }

    func getStats() -> (callbacks: UInt64, nonZero: UInt64) {
        return statsLock.withLock { $0 }
    }

    func start(processObjectIDs: [AudioObjectID], globalPrimeOnly: Bool = false) -> OSStatus {
        stop()

        let description: CATapDescription
        if globalPrimeOnly {
            let exclude: [AudioObjectID] = getSelfProcessObjectID().map { [$0] } ?? []
            description = CATapDescription(stereoGlobalTapButExcludeProcesses: exclude)
            description.name = "Sago UI Permission Prime Tap"
        } else {
            description = CATapDescription(stereoMixdownOfProcesses: processObjectIDs)
            description.name = "Sago UI Spotify Tap"
        }
        description.uuid = UUID()
        description.isPrivate = true
        description.muteBehavior = .unmuted

        var createdTapID = AudioObjectID(kAudioObjectUnknown)
        let tapStatus = AudioHardwareCreateProcessTap(description, &createdTapID)
        guard tapStatus == noErr, createdTapID != AudioObjectID(kAudioObjectUnknown) else {
            return tapStatus != noErr ? tapStatus : -1
        }
        self.tapID = createdTapID

        // Read tap stream format (sample rate, float/int, interleaved/non-interleaved)
        var format = AudioStreamBasicDescription()
        var fmtSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        var fmtAddr = AudioObjectPropertyAddress(
            mSelector: kAudioTapPropertyFormat,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        if AudioObjectGetPropertyData(createdTapID, &fmtAddr, 0, nil, &fmtSize, &format) == noErr {
            applyFormat(format)
        }

        // Read tap UID (prefer HAL property, fallback to description UUID)
        var tapUID = description.uuid.uuidString
        var uidAddr = AudioObjectPropertyAddress(
            mSelector: kAudioTapPropertyUID,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var cfTapUID: Unmanaged<CFString>?
        var uidSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        if AudioObjectGetPropertyData(createdTapID, &uidAddr, 0, nil, &uidSize, &cfTapUID) == noErr,
           let unwrapped = cfTapUID {
            tapUID = unwrapped.takeRetainedValue() as String
        }

        let tapConfig: [String: Any] = [
            kAudioSubTapUIDKey: tapUID,
            kAudioSubTapDriftCompensationKey: true,
        ]

        // Prefer tap-only private aggregate device (survives AirPods / output switching cleanly).
        let aggUID = "com.sagoui.audiosync.agg.\(UUID().uuidString)"
        let tapOnlyDesc: [String: Any] = [
            kAudioAggregateDeviceNameKey: "Sago UI Spotify Aggregate",
            kAudioAggregateDeviceUIDKey: aggUID,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceIsStackedKey: false,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceTapListKey: [tapConfig],
        ]

        var createdAggID = AudioObjectID(kAudioObjectUnknown)
        var aggStatus = AudioHardwareCreateAggregateDevice(tapOnlyDesc as CFDictionary, &createdAggID)

        // Fallback: anchor to default output device if tap-only aggregate fails on a given macOS build.
        if aggStatus != noErr || createdAggID == AudioObjectID(kAudioObjectUnknown) {
            if let outUID = getDefaultOutputDeviceUID() {
                let anchoredDesc: [String: Any] = [
                    kAudioAggregateDeviceNameKey: "Sago UI Spotify Aggregate",
                    kAudioAggregateDeviceUIDKey: aggUID,
                    kAudioAggregateDeviceMainSubDeviceKey: outUID,
                    kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: outUID]],
                    kAudioAggregateDeviceIsPrivateKey: true,
                    kAudioAggregateDeviceIsStackedKey: false,
                    kAudioAggregateDeviceTapAutoStartKey: true,
                    kAudioAggregateDeviceTapListKey: [tapConfig],
                ]
                aggStatus = AudioHardwareCreateAggregateDevice(anchoredDesc as CFDictionary, &createdAggID)
            }
        }

        guard aggStatus == noErr, createdAggID != AudioObjectID(kAudioObjectUnknown) else {
            stop()
            return aggStatus != noErr ? aggStatus : -1
        }
        self.aggregateDeviceID = createdAggID

        // Refresh nominal sample rate from aggregate device if tap format had none
        if sampleRate < 8000.0 {
            var nomSR: Float64 = 0
            var nomSize = UInt32(MemoryLayout<Float64>.size)
            var nomAddr = AudioObjectPropertyAddress(
                mSelector: kAudioDevicePropertyNominalSampleRate,
                mScope: kAudioObjectPropertyScopeGlobal,
                mElement: kAudioObjectPropertyElementMain
            )
            if AudioObjectGetPropertyData(createdAggID, &nomAddr, 0, nil, &nomSize, &nomSR) == noErr,
               nomSR >= 8000.0 && nomSR <= 384000.0 {
                self.sampleRate = nomSR
            }
        }

        statsLock.withLock {
            $0.callbacks = 0
            $0.nonZero = 0
        }
        ring.reset()

        var procID: AudioDeviceIOProcID?
        let blockStatus = AudioDeviceCreateIOProcIDWithBlock(
            &procID,
            createdAggID,
            ioQueue
        ) { [weak self] _, inInputData, _, _, _ in
            self?.handleInput(inInputData)
        }

        guard blockStatus == noErr, let validProcID = procID else {
            stop()
            return blockStatus != noErr ? blockStatus : -1
        }
        self.ioProcID = validProcID

        let startStatus = AudioDeviceStart(createdAggID, validProcID)
        guard startStatus == noErr else {
            stop()
            return startStatus
        }
        return noErr
    }

    func stop() {
        // Strict CoreAudio teardown order: Stop -> DestroyIOProc -> DestroyAggregate -> DestroyTap.
        if let procID = ioProcID, aggregateDeviceID != AudioObjectID(kAudioObjectUnknown) {
            AudioDeviceStop(aggregateDeviceID, procID)
            AudioDeviceDestroyIOProcID(aggregateDeviceID, procID)
        }
        ioProcID = nil

        if aggregateDeviceID != AudioObjectID(kAudioObjectUnknown) {
            AudioHardwareDestroyAggregateDevice(aggregateDeviceID)
            aggregateDeviceID = AudioObjectID(kAudioObjectUnknown)
        }

        if tapID != AudioObjectID(kAudioObjectUnknown) {
            AudioHardwareDestroyProcessTap(tapID)
            tapID = AudioObjectID(kAudioObjectUnknown)
        }
    }

    deinit {
        stop()
    }

    private func applyFormat(_ fmt: AudioStreamBasicDescription) {
        if fmt.mSampleRate >= 8000.0 && fmt.mSampleRate <= 384000.0 {
            self.sampleRate = fmt.mSampleRate
        }
        if fmt.mChannelsPerFrame > 0 {
            self.channels = Int(fmt.mChannelsPerFrame)
        }
        self.isFloat = (fmt.mFormatFlags & kAudioFormatFlagIsFloat) != 0
        self.isNonInterleaved = (fmt.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0
        if fmt.mBitsPerChannel > 0 {
            self.bitsPerChannel = fmt.mBitsPerChannel
        }
    }

    private func handleInput(_ inInputData: UnsafePointer<AudioBufferList>) {
        let abl = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: inInputData))
        guard abl.count > 0 else { return }

        var producedFrames = 0
        var nonZeroInBlock: UInt64 = 0

        if isFloat && bitsPerChannel == 32 {
            if isNonInterleaved || abl.count >= 2 {
                // Non-interleaved Float32 (one buffer per channel)
                let buf0 = abl[0]
                guard let ptr0Raw = buf0.mData, buf0.mDataByteSize > 0 else { return }
                let frames = min(Int(buf0.mDataByteSize) / MemoryLayout<Float>.size, scratchMono.count)
                let p0 = ptr0Raw.assumingMemoryBound(to: Float.self)
                if abl.count >= 2, let ptr1Raw = abl[1].mData,
                   Int(abl[1].mDataByteSize) / MemoryLayout<Float>.size >= frames {
                    let p1 = ptr1Raw.assumingMemoryBound(to: Float.self)
                    for i in 0..<frames {
                        let m = 0.5 * (Double(p0[i]) + Double(p1[i]))
                        scratchMono[i] = m
                        if abs(m) > 1e-7 { nonZeroInBlock += 1 }
                    }
                } else {
                    for i in 0..<frames {
                        let m = Double(p0[i])
                        scratchMono[i] = m
                        if abs(m) > 1e-7 { nonZeroInBlock += 1 }
                    }
                }
                producedFrames = frames
            } else {
                // Interleaved Float32
                let buf0 = abl[0]
                guard let ptrRaw = buf0.mData, buf0.mDataByteSize > 0 else { return }
                let ch = max(1, Int(buf0.mNumberChannels))
                let totalFloats = Int(buf0.mDataByteSize) / MemoryLayout<Float>.size
                let frames = min(totalFloats / ch, scratchMono.count)
                let p = ptrRaw.assumingMemoryBound(to: Float.self)
                if ch >= 2 {
                    for i in 0..<frames {
                        let base = i * ch
                        let m = 0.5 * (Double(p[base]) + Double(p[base + 1]))
                        scratchMono[i] = m
                        if abs(m) > 1e-7 { nonZeroInBlock += 1 }
                    }
                } else {
                    for i in 0..<frames {
                        let m = Double(p[i])
                        scratchMono[i] = m
                        if abs(m) > 1e-7 { nonZeroInBlock += 1 }
                    }
                }
                producedFrames = frames
            }
        } else if !isFloat && bitsPerChannel == 16 {
            // Interleaved Signed Int16 fallback
            let buf0 = abl[0]
            guard let ptrRaw = buf0.mData, buf0.mDataByteSize > 0 else { return }
            let ch = max(1, Int(buf0.mNumberChannels))
            let totalSamples = Int(buf0.mDataByteSize) / MemoryLayout<Int16>.size
            let frames = min(totalSamples / ch, scratchMono.count)
            let p = ptrRaw.assumingMemoryBound(to: Int16.self)
            let inv = 1.0 / 32768.0
            for i in 0..<frames {
                let base = i * ch
                let m = ch >= 2
                    ? 0.5 * (Double(p[base]) + Double(p[base + 1])) * inv
                    : Double(p[base]) * inv
                scratchMono[i] = m
                if abs(m) > 1e-7 { nonZeroInBlock += 1 }
            }
            producedFrames = frames
        }

        statsLock.withLock {
            $0.callbacks += 1
            $0.nonZero += nonZeroInBlock
        }

        if producedFrames > 0 {
            scratchMono.withUnsafeBufferPointer { bufPtr in
                if let base = bufPtr.baseAddress {
                    ring.push(monoSamples: base, count: producedFrames)
                }
            }
        }
    }
}

// =============================================================================
// Localhost Bridge Server (WS + SSE + HTTP on 127.0.0.1 & ::1)
// =============================================================================

private final class BridgeServer: @unchecked Sendable {
    let port: UInt16
    let logPath: String
    private let startNs = DispatchTime.now().uptimeNanoseconds

    private let runLock = NSLock()
    private var _running = true
    var running: Bool {
        get { runLock.lock(); defer { runLock.unlock() }; return _running }
        set { runLock.lock(); _running = newValue; runLock.unlock() }
    }

    private let clientLock = NSLock()
    private var wsClients: [Int32] = []
    private var sseClients: [Int32] = []

    private let stateLock = NSLock()
    private var stSub = 0.0
    private var stBass = 0.0
    private var stMid = 0.0
    private var stHigh = 0.0
    private var stEnergy = 0.0
    private var stDb = -120.0
    private var stKick = 0.0
    private var stSnare = 0.0
    private var stPiano = 0.0
    private var stDrop = 0.0
    private var stBands = [Double](repeating: 0.0, count: BAND_COUNT)
    private var lastHttpPollMs: Int64 = -10000

    private var listenFd4: Int32 = -1
    private var listenFd6: Int32 = -1
    private let wakeSem = DispatchSemaphore(value: 0)

    init(port: UInt16, logPath: String) {
        self.port = port
        self.logPath = logPath
    }

    func elapsedMs() -> Int64 {
        return monotonicMs(since: startNs)
    }

    func wake() {
        wakeSem.signal()
    }

    func formatJSON(
        sub: Double, bass: Double, mid: Double, high: Double, energy: Double,
        kick: Double, snare: Double, piano: Double, drop: Double,
        db: Double, bands: [Double]?, tsMs: Int64
    ) -> String {
        var bParts = [String]()
        bParts.reserveCapacity(BAND_COUNT)
        for i in 0..<BAND_COUNT {
            let val = (bands != nil && i < bands!.count) ? bands![i] : 0.0
            bParts.append(fmt(val, 2))
        }
        return "{\"t\":\(tsMs),\"db\":\(fmt(db, 1)),"
            + "\"s\":\(fmt(sub, 3)),\"b\":\(fmt(bass, 3)),\"m\":\(fmt(mid, 3)),\"h\":\(fmt(high, 3)),\"e\":\(fmt(energy, 3)),"
            + "\"k\":\(fmt(kick, 3)),\"n\":\(fmt(snare, 3)),\"p\":\(fmt(piano, 3)),\"d\":\(fmt(drop, 3)),"
            + "\"v\":[\(bParts.joined(separator: ","))]}"
    }

    static func buildWSTextFrame(_ payload: String) -> [UInt8] {
        let utf8 = Array(payload.utf8)
        let n = utf8.count
        var frame = [UInt8]()
        frame.reserveCapacity(n + 4)
        frame.append(0x81)
        if n < 126 {
            frame.append(UInt8(n))
        } else {
            frame.append(126)
            frame.append(UInt8((n >> 8) & 0xFF))
            frame.append(UInt8(n & 0xFF))
        }
        frame.append(contentsOf: utf8)
        return frame
    }

    func snapshotJSON() -> String {
        let nowMs = elapsedMs()
        stateLock.lock()
        let payload = formatJSON(
            sub: stSub, bass: stBass, mid: stMid, high: stHigh, energy: stEnergy,
            kick: 0.0, snare: 0.0, piano: 0.0, drop: 0.0,
            db: stDb, bands: stBands, tsMs: nowMs
        )
        stateLock.unlock()
        return payload
    }

    func updateState(
        sub: Double, bass: Double, mid: Double, high: Double, energy: Double,
        kick: Double, snare: Double, piano: Double, drop: Double,
        db: Double, bands: [Double]?
    ) {
        stateLock.lock()
        stSub = sub
        stBass = bass
        stMid = mid
        stHigh = high
        stEnergy = energy
        stDb = db
        if kick > stKick { stKick = kick }
        if snare > stSnare { stSnare = snare }
        if piano > stPiano { stPiano = piano }
        if drop > stDrop { stDrop = drop }
        if let b = bands, b.count == BAND_COUNT {
            for i in 0..<BAND_COUNT { stBands[i] = b[i] }
        } else {
            for i in 0..<BAND_COUNT { stBands[i] = 0.0 }
        }
        stateLock.unlock()
    }

    func consumeLatchedJSON() -> String {
        let nowMs = elapsedMs()
        stateLock.lock()
        lastHttpPollMs = nowMs
        let payload = formatJSON(
            sub: stSub, bass: stBass, mid: stMid, high: stHigh, energy: stEnergy,
            kick: stKick, snare: stSnare, piano: stPiano, drop: stDrop,
            db: stDb, bands: stBands, tsMs: nowMs
        )
        stKick = 0.0
        stSnare = 0.0
        stPiano = 0.0
        stDrop = 0.0
        stateLock.unlock()
        return payload
    }

    func hasActiveConsumers(_ nowMs: Int64) -> (hasStream: Bool, hasHttp: Bool) {
        clientLock.lock()
        let hasStream = !wsClients.isEmpty || !sseClients.isEmpty
        clientLock.unlock()

        stateLock.lock()
        let hasHttp = (nowMs - lastHttpPollMs) < 3000
        stateLock.unlock()
        return (hasStream, hasHttp)
    }

    @discardableResult
    private static func sendAll(fd: Int32, bytes: [UInt8]) -> Bool {
        var sent = 0
        let total = bytes.count
        return bytes.withUnsafeBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return false }
            while sent < total {
                let n = Darwin.send(fd, base.advanced(by: sent), total - sent, 0)
                if n > 0 {
                    sent += n
                } else if n < 0 && (errno == EINTR) {
                    continue
                } else {
                    return false
                }
            }
            return true
        }
    }

    func broadcast(_ payload: String) {
        let wsFrame = Self.buildWSTextFrame(payload)
        let sseFrame = Array("data: \(payload)\n\n".utf8)

        clientLock.lock()
        if !wsClients.isEmpty {
            wsClients = sendToList(clients: wsClients, frame: wsFrame, isWS: true)
        }
        if !sseClients.isEmpty {
            sseClients = sendToList(clients: sseClients, frame: sseFrame, isWS: false)
        }
        clientLock.unlock()
    }

    private func sendToList(clients: [Int32], frame: [UInt8], isWS: Bool) -> [Int32] {
        var alive: [Int32] = []
        alive.reserveCapacity(clients.count)
        var peekBuf = [UInt8](repeating: 0, count: 256)

        for fd in clients {
            var pfd = pollfd(fd: fd, events: Int16(POLLIN | POLLOUT), revents: 0)
            let pr = Darwin.poll(&pfd, 1, 0)
            if pr < 0 || (pfd.revents & Int16(POLLERR | POLLHUP | POLLNVAL)) != 0 {
                Darwin.close(fd)
                continue
            }
            if (pfd.revents & Int16(POLLIN)) != 0 {
                let nr = Darwin.recv(fd, &peekBuf, peekBuf.count, MSG_DONTWAIT)
                if nr <= 0 {
                    Darwin.close(fd)
                    continue
                }
                if isWS {
                    let opcode = peekBuf[0] & 0x0F
                    if opcode == 0x08 {
                        Darwin.close(fd)
                        continue
                    }
                    if opcode == 0x09 && (pfd.revents & Int16(POLLOUT)) != 0 {
                        _ = Self.sendAll(fd: fd, bytes: [0x8A, 0x00])
                    }
                }
            }
            if (pfd.revents & Int16(POLLOUT)) != 0 {
                if !Self.sendAll(fd: fd, bytes: frame) {
                    Darwin.close(fd)
                    continue
                }
            }
            alive.append(fd)
        }
        return alive
    }

    private static func configureClientSocket(_ fd: Int32) {
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &yes, socklen_t(MemoryLayout<Int32>.size))
        var tv = timeval(tv_sec: 3, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
    }

    private func handleClient(_ fd: Int32) {
        Self.configureClientSocket(fd)

        var reqBuf = [UInt8](repeating: 0, count: 4096)
        let nRead = Darwin.recv(fd, &reqBuf, reqBuf.count, 0)
        guard nRead > 0 else {
            Darwin.close(fd)
            return
        }

        let reqStr = String(decoding: reqBuf[0..<nRead], as: UTF8.self)
        let lines = reqStr.components(separatedBy: "\r\n").filter { !$0.isEmpty }
        guard let firstLine = lines.first else {
            Darwin.close(fd)
            return
        }

        var wsKey = ""
        var origin = ""
        for ln in lines.dropFirst() {
            let low = ln.lowercased()
            if low.hasPrefix("sec-websocket-key:"), let idx = ln.firstIndex(of: ":") {
                wsKey = ln[ln.index(after: idx)...].trimmingCharacters(in: .whitespaces)
            } else if low.hasPrefix("origin:"), let idx = ln.firstIndex(of: ":") {
                origin = ln[ln.index(after: idx)...].trimmingCharacters(in: .whitespaces)
            }
        }

        if !isAllowedOrigin(origin) {
            let resp = "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            _ = Self.sendAll(fd: fd, bytes: Array(resp.utf8))
            Darwin.close(fd)
            return
        }

        let corsOrigin = origin.isEmpty ? "https://xpui.app.spotify.com" : origin

        if !wsKey.isEmpty {
            let digest = Insecure.SHA1.hash(data: Data((wsKey + WS_GUID).utf8))
            let accept = Data(digest).base64EncodedString()
            let resp = "HTTP/1.1 101 Switching Protocols\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Accept: \(accept)\r\n\r\n"
            let hello = Self.buildWSTextFrame(snapshotJSON())
            var packet = Array(resp.utf8)
            packet.append(contentsOf: hello)
            if !Self.sendAll(fd: fd, bytes: packet) {
                Darwin.close(fd)
                return
            }
            var shortTv = timeval(tv_sec: 0, tv_usec: 50_000)
            setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &shortTv, socklen_t(MemoryLayout<timeval>.size))

            clientLock.lock()
            wsClients.append(fd)
            let cnt = wsClients.count
            clientLock.unlock()
            wake()
            print("[Sago Audio Sync] Spotify connected [WS] (clients: \(cnt))")
            fflush(stdout)
            return
        }

        if firstLine.uppercased().hasPrefix("OPTIONS ") {
            let resp = "HTTP/1.1 204 No Content\r\n"
                + "Access-Control-Allow-Origin: \(corsOrigin)\r\n"
                + "Vary: Origin\r\n"
                + "Access-Control-Allow-Methods: GET, OPTIONS\r\n"
                + "Access-Control-Allow-Headers: *\r\n"
                + "Access-Control-Allow-Private-Network: true\r\n"
                + "Connection: close\r\n\r\n"
            _ = Self.sendAll(fd: fd, bytes: Array(resp.utf8))
            Darwin.close(fd)
            return
        }

        if firstLine.lowercased().contains(" /events") {
            let initJSON = snapshotJSON()
            let resp = "HTTP/1.1 200 OK\r\n"
                + "Content-Type: text/event-stream\r\n"
                + "Cache-Control: no-cache\r\n"
                + "Connection: keep-alive\r\n"
                + "Access-Control-Allow-Origin: \(corsOrigin)\r\n"
                + "Vary: Origin\r\n"
                + "Access-Control-Allow-Private-Network: true\r\n\r\n"
                + "data: \(initJSON)\n\n"
            if !Self.sendAll(fd: fd, bytes: Array(resp.utf8)) {
                Darwin.close(fd)
                return
            }
            var shortTv = timeval(tv_sec: 0, tv_usec: 50_000)
            setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &shortTv, socklen_t(MemoryLayout<timeval>.size))

            clientLock.lock()
            sseClients.append(fd)
            let cnt = sseClients.count
            clientLock.unlock()
            wake()
            print("[Sago Audio Sync] Spotify connected [SSE] (clients: \(cnt))")
            fflush(stdout)
            return
        }

        wake()
        let body = consumeLatchedJSON()
        let bodyBytes = Array(body.utf8)
        let header = "HTTP/1.1 200 OK\r\n"
            + "Content-Type: application/json\r\n"
            + "Content-Length: \(bodyBytes.count)\r\n"
            + "Cache-Control: no-store\r\n"
            + "Access-Control-Allow-Origin: \(corsOrigin)\r\n"
            + "Vary: Origin\r\n"
            + "Access-Control-Allow-Private-Network: true\r\n"
            + "Connection: close\r\n\r\n"
        var packet = Array(header.utf8)
        packet.append(contentsOf: bodyBytes)
        _ = Self.sendAll(fd: fd, bytes: packet)
        Darwin.close(fd)
    }

    private func startIPv4Listener() -> Int32 {
        let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return -1 }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr)

        let bindRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindRes == 0, Darwin.listen(fd, 16) == 0 else {
            Darwin.close(fd)
            return -1
        }
        return fd
    }

    private func startIPv6Listener() -> Int32 {
        let fd = Darwin.socket(AF_INET6, SOCK_STREAM, 0)
        guard fd >= 0 else { return -1 }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, IPPROTO_IPV6, IPV6_V6ONLY, &yes, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in6()
        addr.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size)
        addr.sin6_family = sa_family_t(AF_INET6)
        addr.sin6_port = port.bigEndian
        inet_pton(AF_INET6, "::1", &addr.sin6_addr)

        let bindRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in6>.size))
            }
        }
        guard bindRes == 0, Darwin.listen(fd, 16) == 0 else {
            Darwin.close(fd)
            return -1
        }
        return fd
    }

    private func spawnAcceptThread(listenFd: Int32) {
        let q = DispatchQueue(label: "com.sagoui.audiosync.accept.\(listenFd)", attributes: .concurrent)
        DispatchQueue.global(qos: .utility).async { [weak self] in
            while let self = self, self.running {
                var storage = sockaddr_storage()
                var len = socklen_t(MemoryLayout<sockaddr_storage>.size)
                let clientFd = withUnsafeMutablePointer(to: &storage) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        Darwin.accept(listenFd, $0, &len)
                    }
                }
                if clientFd >= 0 {
                    q.async { [weak self] in
                        self?.handleClient(clientFd)
                    }
                } else if !self.running {
                    break
                } else if errno != EINTR {
                    Thread.sleep(forTimeInterval: 0.05)
                }
            }
        }
    }

    private func idleWait(seconds: Double) {
        let nowMs = elapsedMs()
        let (hasStream, _) = hasActiveConsumers(nowMs)
        updateState(sub: 0, bass: 0, mid: 0, high: 0, energy: 0, kick: 0, snare: 0, piano: 0, drop: 0, db: -120.0, bands: nil)
        if hasStream {
            broadcast(formatJSON(sub: 0, bass: 0, mid: 0, high: 0, energy: 0, kick: 0, snare: 0, piano: 0, drop: 0, db: -120.0, bands: nil, tsMs: nowMs))
        }
        let waitSec = hasStream ? min(0.45, seconds) : seconds
        _ = wakeSem.wait(timeout: .now() + waitSec)
    }

    // =========================================================================
    // Main CoreAudio Tap + DSP Loop (Exact v3 DSP Parity)
    // =========================================================================

    @available(macOS 14.2, *)
    private func audioLoop() {
        let fft = Radix2FFT(size: FFT_SIZE)
        let transferRing = PCMTransferRing()
        let tapSession = CoreAudioTapSession(ring: transferRing)

        var ring = [Double](repeating: 0.0, count: FFT_SIZE)
        var ringPos = 0
        var fftRe = [Double](repeating: 0.0, count: FFT_SIZE)
        var fftIm = [Double](repeating: 0.0, count: FFT_SIZE)
        var curMag = [Double](repeating: 0.0, count: HALF_FFT)
        var prevMag = [Double](repeating: 0.0, count: HALF_FFT)
        var bands = [Double](repeating: 0.0, count: BAND_COUNT)
        var popScratch = [Double](repeating: 0.0, count: 2048)

        var agcPeak = 0.14
        var refRms = 0.06
        var bassFluxMean = 0.035
        var midFluxMean = 0.030
        var highMidFluxMean = 0.025

        var lp1 = 0.0
        var lp2 = 0.0
        var tdBassEnv = 0.0
        var tdBassFastMean = 0.02

        var slowRms3s = 0.06
        var slowSub3s = 0.05
        var fastRms = 0.04

        var lastKickMs: Int64 = -1000
        var lastSnareMs: Int64 = -1000
        var lastPianoMs: Int64 = -1000
        var lastDropMs: Int64 = -5000
        var lastLogMs: Int64 = 0
        var lastSilentBroadcastMs: Int64 = 0

        var logHandle: FileHandle?
        if !logPath.isEmpty {
            FileManager.default.createFile(atPath: logPath, contents: nil)
            logHandle = FileHandle(forWritingAtPath: logPath)
            if let hdr = "time_ms,db,rms,sub,bass,mid,high,kick,snare,piano,drop,agcPeak\n".data(using: .utf8) {
                logHandle?.write(hdr)
            }
        }
        defer {
            tapSession.stop()
            try? logHandle?.close()
        }

        var loggedPermissionHint = false

        while running {
            if !isSpotifyAppRunning() {
                idleWait(seconds: 1.5)
                continue
            }

            let spotifyObjs = findSpotifyProcessObjectIDs()
            if spotifyObjs.isEmpty {
                // Spotify is open but has not registered an audio process object yet (idle/paused).
                idleWait(seconds: 0.6)
                continue
            }

            let status = tapSession.start(processObjectIDs: spotifyObjs, globalPrimeOnly: false)
            if status != noErr {
                print("[Sago Audio Sync] CoreAudio Process Tap init failed (OSStatus \(status)); retrying...")
                fflush(stdout)
                idleWait(seconds: 1.5)
                continue
            }

            let sr = tapSession.sampleRate
            let lpAlpha = 1.0 - exp(-2.0 * Double.pi * 125.0 / sr)
            let hzPerBin = sr / Double(FFT_SIZE)
            let bSubEnd = clampInt(Int(round(95.0 / hzPerBin)), 1, HALF_FFT - 1)
            let bBassEnd = clampInt(Int(round(210.0 / hzPerBin)), bSubEnd + 1, HALF_FFT - 1)
            let bPianoStart = clampInt(Int(round(220.0 / hzPerBin)), 1, HALF_FFT - 1)
            let bPianoEnd = clampInt(Int(round(1800.0 / hzPerBin)), bPianoStart + 1, HALF_FFT - 1)
            let bSnareStart = clampInt(Int(round(900.0 / hzPerBin)), 1, HALF_FFT - 1)
            let bSnareEnd = clampInt(Int(round(4200.0 / hzPerBin)), bSnareStart + 1, HALF_FFT - 1)
            let bHighStart = clampInt(Int(round(3600.0 / hzPerBin)), 1, HALF_FFT - 1)
            let bHighEnd = clampInt(Int(round(14000.0 / hzPerBin)), bHighStart + 1, HALF_FFT - 1)

            let minLog = log(38.0)
            let maxLog = log(min(13500.0, sr * 0.45))
            var bandRanges: [(Int, Int)] = []
            bandRanges.reserveCapacity(BAND_COUNT)
            for b in 0..<BAND_COUNT {
                let f0 = exp(minLog + (maxLog - minLog) * Double(b) / Double(BAND_COUNT))
                let f1 = exp(minLog + (maxLog - minLog) * Double(b + 1) / Double(BAND_COUNT))
                let i0 = clampInt(Int(round(f0 / hzPerBin)), 1, HALF_FFT - 1)
                let i1 = clampInt(Int(round(f1 / hzPerBin)), i0, HALF_FFT - 1)
                bandRanges.append((i0, i1))
            }

            // Target ~94 Hz DSP frame rate regardless of hardware sample rate (512 samples @ 48 kHz)
            let hopFrames = max(512, Int(round(sr / 93.75)))
            var samplesSinceHop = 0
            var packetBassPeak = 0.0
            let tapStartedMs = elapsedMs()
            var lastRecheckMs = tapStartedMs

            print("[Sago Audio Sync] ISOLATED MODE: Capturing Spotify CoreAudio Process Tap (\(spotifyObjs.count) proc obj) | \(Int(sr))Hz")
            fflush(stdout)

            while running {
                let waitRes = transferRing.dataReady.wait(timeout: .now() + 0.15)
                let nowMs = elapsedMs()

                // Periodically check if Spotify closed or spawned/swapped helper audio processes
                if nowMs - lastRecheckMs >= 2000 {
                    lastRecheckMs = nowMs
                    let currentObjs = findSpotifyProcessObjectIDs()
                    if currentObjs != spotifyObjs {
                        print("[Sago Audio Sync] Spotify audio process list changed; re-locking tap...")
                        fflush(stdout)
                        break
                    }
                    // TCC zero-buffer watchdog (macOS silently delivers 0.0 when audio capture is denied)
                    if (nowMs - tapStartedMs) > 8000 {
                        let stats = tapSession.getStats()
                        let (hasStream, hasHttp) = hasActiveConsumers(nowMs)
                        if stats.callbacks > 100 && stats.nonZero == 0 && (hasStream || hasHttp) {
                            if !loggedPermissionHint {
                                loggedPermissionHint = true
                                print("[Sago Audio Sync] WARNING: Tap is receiving pure silence. If Spotify is playing, allow SagoAudioSync in System Settings -> Privacy & Security -> Screen & System Audio Recording -> System Audio Recording Only.")
                                fflush(stdout)
                            }
                            // Re-create the tap so granting TCC permission takes effect automatically without restart.
                            break
                        }
                    }
                }

                if waitRes == .timedOut {
                    continue
                }

                while running {
                    let got = transferRing.pop(into: &popScratch, maxCount: popScratch.count)
                    if got <= 0 { break }

                    for i in 0..<got {
                        let mono = popScratch[i]
                        ring[ringPos] = mono
                        ringPos = (ringPos + 1) & (FFT_SIZE - 1)
                        lp1 += lpAlpha * (mono - lp1)
                        lp2 += lpAlpha * (lp1 - lp2)
                        let absLp = abs(lp2)
                        if absLp > packetBassPeak { packetBassPeak = absLp }
                        samplesSinceHop += 1

                        if samplesSinceHop >= hopFrames {
                            samplesSinceHop = 0
                            let frameNowMs = elapsedMs()
                            let (hasStream, hasHttp) = hasActiveConsumers(frameNowMs)
                            if !(hasStream || hasHttp || logHandle != nil) {
                                packetBassPeak = 0.0
                                continue
                            }

                            var recentSq = 0.0
                            let startRecent = (ringPos - 512 + FFT_SIZE) & (FFT_SIZE - 1)
                            for r in 0..<512 {
                                let s = ring[(startRecent + r) & (FFT_SIZE - 1)]
                                recentSq += s * s
                            }
                            let rms = sqrt(recentSq / 512.0)
                            let db = 20.0 * log10(rms + 1e-6)

                            if rms > 0.012 {
                                if rms > refRms {
                                    refRms = refRms * 0.90 + rms * 0.10
                                } else {
                                    refRms = max(0.025, refRms * 0.9985 + rms * 0.0015)
                                }
                            }

                            if db < -50.0 {
                                tdBassEnv *= 0.80
                                packetBassPeak = 0.0
                                updateState(sub: 0, bass: 0, mid: 0, high: 0, energy: 0, kick: 0, snare: 0, piano: 0, drop: 0, db: db, bands: nil)
                                if hasStream && (frameNowMs - lastSilentBroadcastMs >= 140) {
                                    lastSilentBroadcastMs = frameNowMs
                                    broadcast(formatJSON(sub: 0, bass: 0, mid: 0, high: 0, energy: 0, kick: 0, snare: 0, piano: 0, drop: 0, db: db, bands: nil, tsMs: frameNowMs))
                                }
                                continue
                            }

                            let invFFT = 1.0 / (Double(FFT_SIZE) * 0.25)
                            for k in 0..<FFT_SIZE {
                                fftRe[k] = ring[(ringPos + k) & (FFT_SIZE - 1)] * fft.window[k]
                                fftIm[k] = 0.0
                            }
                            fft.transform(re: &fftRe, im: &fftIm)
                            for k in 1..<HALF_FFT {
                                curMag[k] = hypot(fftRe[k], fftIm[k]) * invFFT
                            }

                            var frameMax = 0.0
                            var rawSubSum = 0.0
                            var rawMidSum = 0.0
                            for k in 1..<HALF_FFT {
                                let mag = curMag[k]
                                if k <= bPianoEnd && mag > frameMax { frameMax = mag }
                                if k <= bSubEnd {
                                    rawSubSum += mag
                                } else if k >= bPianoStart && k <= bPianoEnd {
                                    rawMidSum += mag
                                }
                            }

                            let agcFloor = max(0.055, refRms * 0.95)
                            if frameMax > agcPeak {
                                agcPeak = agcPeak * 0.78 + frameMax * 0.22
                            } else {
                                agcPeak = max(agcFloor, agcPeak * 0.996)
                            }

                            let relToRef = rms / max(0.03, refRms)
                            let loudGate = clamp((db + 42.0) / 18.0, 0.0, 1.0) * clamp(relToRef * 1.15, 0.0, 1.0)
                            let invGain = 1.0 / max(agcFloor, agcPeak)

                            var accSub = 0.0, accBass = 0.0, accMid = 0.0, accHigh = 0.0
                            var bassFlux = 0.0, pianoFlux = 0.0, snareFlux = 0.0

                            for k in 1..<HALF_FFT {
                                let weight = k <= bBassEnd ? 1.0 : (k <= bPianoEnd ? 1.35 : 2.1)
                                let norm = clamp(curMag[k] * invGain * weight, 0.0, 1.0)
                                let diff = norm - prevMag[k]
                                prevMag[k] = norm

                                if k <= bSubEnd {
                                    accSub += norm
                                    if diff > 0 { bassFlux += diff * 1.45 }
                                } else if k <= bBassEnd {
                                    accBass += norm
                                    if diff > 0 { bassFlux += diff }
                                }
                                if k >= bPianoStart && k <= bPianoEnd {
                                    accMid += norm
                                    if diff > 0 { pianoFlux += diff }
                                }
                                if k >= bSnareStart && k <= bSnareEnd && diff > 0 {
                                    snareFlux += diff
                                }
                                if k >= bHighStart && k <= bHighEnd {
                                    accHigh += norm
                                }
                            }

                            let sub = clamp((accSub / Double(max(1, bSubEnd))) * loudGate, 0.0, 1.0)
                            let bass = clamp((accBass / Double(max(1, bBassEnd - bSubEnd))) * loudGate, 0.0, 1.0)
                            let mid = clamp((accMid / Double(max(1, bPianoEnd - bPianoStart + 1))) * clamp((db + 46.0) / 16.0, 0.0, 1.0), 0.0, 1.0)
                            let high = clamp((accHigh / Double(max(1, bHighEnd - bHighStart + 1))) * loudGate, 0.0, 1.0)

                            let tdNorm = clamp(packetBassPeak / max(0.06, refRms * 1.85), 0.0, 1.0)
                            let tdJump = tdNorm - tdBassEnv
                            tdBassEnv = tdNorm > tdBassEnv
                                ? (tdBassEnv * 0.35 + tdNorm * 0.65)
                                : (tdBassEnv * 0.80 + tdNorm * 0.20)
                            tdBassFastMean = tdBassFastMean * 0.90 + tdBassEnv * 0.10
                            packetBassPeak = 0.0

                            let normBassFlux = bassFlux / Double(max(1, bBassEnd))
                            let normPianoFlux = pianoFlux / Double(max(1, bPianoEnd - bPianoStart + 1))
                            let normSnareFlux = snareFlux / Double(max(1, bSnareEnd - bSnareStart + 1))

                            bassFluxMean = max(0.018, bassFluxMean * 0.89 + normBassFlux * 0.11)
                            midFluxMean = max(0.016, midFluxMean * 0.89 + normPianoFlux * 0.11)
                            highMidFluxMean = max(0.014, highMidFluxMean * 0.89 + normSnareFlux * 0.11)

                            let rawSubAvg = rawSubSum / Double(max(1, bSubEnd))
                            let rawMidAvg = rawMidSum / Double(max(1, bPianoEnd - bPianoStart + 1))
                            let bassDominance = rawSubAvg / max(0.002, rawSubAvg + rawMidAvg * 0.85)

                            let energy = clamp((sub * 0.34 + bass * 0.30 + mid * 0.24 + high * 0.12) * max(0.35, loudGate), 0.0, 1.0)
                            fastRms = fastRms * 0.65 + rms * 0.35
                            slowRms3s = max(0.015, slowRms3s * 0.993 + rms * 0.007)
                            slowSub3s = slowSub3s * 0.993 + sub * 0.007

                            var kick = 0.0, snare = 0.0, piano = 0.0, drop = 0.0
                            let bassEnergy = sub * 0.60 + bass * 0.40

                            let tdPunch = tdJump > 0.16 && tdNorm > tdBassFastMean * 1.48 && tdNorm > 0.32 && bassEnergy > 0.30
                            let fftPunch = normBassFlux > bassFluxMean * 1.58 + 0.030 && bassEnergy > 0.32
                            if (tdPunch || fftPunch)
                                && db > -20.5
                                && loudGate > 0.48
                                && bassDominance > 0.36
                                && (frameNowMs - lastKickMs) > 105
                                && (frameNowMs - lastSnareMs) > 55 {
                                lastKickMs = frameNowMs
                                let ratio = max(normBassFlux / max(0.04, bassFluxMean * 2.25), tdJump * 2.1)
                                kick = max(0.34, clamp((ratio * 0.42 + bassEnergy * 0.58) * loudGate, 0.0, 1.0))
                            }

                            if kick == 0.0
                                && normSnareFlux > highMidFluxMean * 1.75 + 0.025
                                && db > -26.0
                                && loudGate > 0.40
                                && (frameNowMs - lastSnareMs) > 130
                                && (frameNowMs - lastKickMs) > 55 {
                                lastSnareMs = frameNowMs
                                snare = max(0.30, clamp((normSnareFlux / max(0.04, highMidFluxMean * 2.35)) * 0.72 * loudGate, 0.0, 1.0))
                            }

                            if kick == 0.0
                                && snare == 0.0
                                && normPianoFlux > midFluxMean * 1.55 + 0.017
                                && mid > 0.12
                                && db > -40.0
                                && (frameNowMs - lastPianoMs) > 130
                                && (frameNowMs - lastKickMs) > 180 {
                                lastPianoMs = frameNowMs
                                let softScale = clamp((db + 40.0) / 22.0, 0.0, 1.0)
                                piano = max(0.28, clamp((normPianoFlux / max(0.032, midFluxMean * 2.25)) * 0.62 * softScale + mid * 0.32, 0.0, 1.0))
                            }

                            let realBreakdownSurge = (fastRms > slowRms3s * 2.15) && (sub + bass > 0.85) && (slowSub3s < 0.24)
                            let hugeClimaxHit = (db > -8.5) && (sub > 0.65) && (normBassFlux > bassFluxMean * 3.1) && (fastRms > slowRms3s * 1.65)
                            if kick > 0.60
                                && db > -14.5
                                && loudGate > 0.75
                                && bassDominance > 0.40
                                && (frameNowMs - lastDropMs) > 6000
                                && (realBreakdownSurge || hugeClimaxHit) {
                                lastDropMs = frameNowMs
                                drop = clamp(0.80 + kick * 0.20, 0.0, 1.0)
                            }

                            let bandGate = clamp((db + 46.0) / 18.0, 0.0, 1.0)
                            for b in 0..<BAND_COUNT {
                                let (i0, i1) = bandRanges[b]
                                var sBand = 0.0
                                for k in i0...i1 { sBand += prevMag[k] }
                                bands[b] = clamp((sBand / Double(i1 - i0 + 1)) * bandGate, 0.0, 1.0)
                            }

                            updateState(sub: sub, bass: bass, mid: mid, high: high, energy: energy, kick: kick, snare: snare, piano: piano, drop: drop, db: db, bands: bands)
                            if hasStream {
                                broadcast(formatJSON(sub: sub, bass: bass, mid: mid, high: high, energy: energy, kick: kick, snare: snare, piano: piano, drop: drop, db: db, bands: bands, tsMs: frameNowMs))
                            }

                            if let lh = logHandle, (kick > 0 || snare > 0 || piano > 0 || drop > 0 || (frameNowMs - lastLogMs) > 250) {
                                lastLogMs = frameNowMs
                                let line = "\(frameNowMs),\(fmt(db, 1)),\(fmt(rms, 4)),\(fmt(sub, 2)),\(fmt(bass, 2)),\(fmt(mid, 2)),\(fmt(high, 2)),\(fmt(kick, 2)),\(fmt(snare, 2)),\(fmt(piano, 2)),\(fmt(drop, 2)),\(fmt(agcPeak, 3))\n"
                                if let data = line.data(using: .utf8) { lh.write(data) }
                            }
                        }
                    }
                }
            }

            tapSession.stop()
            Thread.sleep(forTimeInterval: 0.25)
        }
    }

    func stop() {
        running = false
        wake()
        if listenFd4 >= 0 { Darwin.close(listenFd4); listenFd4 = -1 }
        if listenFd6 >= 0 { Darwin.close(listenFd6); listenFd6 = -1 }
        clientLock.lock()
        for fd in wsClients { Darwin.close(fd) }
        for fd in sseClients { Darwin.close(fd) }
        wsClients.removeAll()
        sseClients.removeAll()
        clientLock.unlock()
    }

    func run() -> Int32 {
        listenFd4 = startIPv4Listener()
        if listenFd4 < 0 {
            print("[Sago Audio Sync] ERROR: Failed to bind 127.0.0.1:\(port) (errno \(errno)).")
            fflush(stdout)
            return 1
        }
        spawnAcceptThread(listenFd: listenFd4)

        listenFd6 = startIPv6Listener()
        if listenFd6 >= 0 {
            spawnAcceptThread(listenFd: listenFd6)
        }

        if #available(macOS 14.2, *) {
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                self?.audioLoop()
            }
        } else {
            print("[Sago Audio Sync] ERROR: CoreAudio Process Tap requires macOS 14.2 (Sonoma) or newer.")
            fflush(stdout)
            stop()
            return 1
        }

        while running {
            Thread.sleep(forTimeInterval: 0.25)
        }
        stop()
        return 0
    }
}

// =============================================================================
// CLI Entry Point & Single-Instance Lock
// =============================================================================

private func runSelfCheck() -> Int32 {
    let ver = ProcessInfo.processInfo.operatingSystemVersion
    let verStr = "\(ver.majorVersion).\(ver.minorVersion).\(ver.patchVersion)"
    guard #available(macOS 14.2, *) else {
        print("[Sago Audio Sync] ERR: macOS \(verStr) detected. CoreAudio Process Tap requires macOS 14.2+ (use BlackHole 2ch fallback).")
        return 1
    }
    let objs = findSpotifyProcessObjectIDs()
    if !objs.isEmpty {
        print("[Sago Audio Sync] Self-check: OK [SPOTIFY-ONLY COREAUDIO TAP, \(objs.count) process obj(s)] | macOS \(verStr)")
    } else if isSpotifyAppRunning() {
        print("[Sago Audio Sync] Self-check: INFO Spotify is open but idle (start playback to lock CoreAudio tap) | macOS \(verStr)")
    } else {
        print("[Sago Audio Sync] Self-check: OK (waiting for Spotify to launch) | macOS \(verStr)")
    }
    return 0
}

private func runPrimeTCC() -> Int32 {
    guard #available(macOS 14.2, *) else { return 1 }
    let ring = PCMTransferRing()
    let session = CoreAudioTapSession(ring: ring)
    let spotifyObjs = findSpotifyProcessObjectIDs()
    let status: OSStatus
    if !spotifyObjs.isEmpty {
        status = session.start(processObjectIDs: spotifyObjs, globalPrimeOnly: false)
    } else {
        status = session.start(processObjectIDs: [], globalPrimeOnly: true)
    }
    if status == noErr {
        // Give macOS TCC a brief moment to register the bundle and display the audio capture prompt.
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 1.5))
        session.stop()
        return 0
    }
    print("[Sago Audio Sync] TCC prime tap returned OSStatus \(status)")
    return 0
}

private func acquireInstanceLock(port: UInt16) -> Int32 {
    let lockPath = "/tmp/sago_ui_audio_sync_\(getuid())_\(port).lock"
    let fd = Darwin.open(lockPath, O_CREAT | O_RDWR, mode_t(0o600))
    guard fd >= 0 else { return -1 }
    if Darwin.flock(fd, LOCK_EX | LOCK_NB) != 0 {
        Darwin.close(fd)
        return -2
    }
    return fd
}

private func runMain() -> Int32 {
    // Never die on closed client sockets
    Darwin.signal(SIGPIPE, SIG_IGN)

    var port: UInt16 = 29771
    var checkMode = false
    var primeTCC = false
    var enableLog = false

    let args = CommandLine.arguments
    var idx = 1
    while idx < args.count {
        let arg = args[idx]
        if arg == "--check" {
            checkMode = true
        } else if arg == "--prime-tcc" {
            primeTCC = true
        } else if arg == "--log" {
            enableLog = true
        } else if arg == "--port", idx + 1 < args.count, let parsed = UInt16(args[idx + 1]) {
            port = parsed
            idx += 1
        }
        idx += 1
    }

    if checkMode {
        return runSelfCheck()
    }
    if primeTCC {
        return runPrimeTCC()
    }

    let lockFd = acquireInstanceLock(port: port)
    if lockFd == -2 {
        print("[Sago Audio Sync] Already running in the background (port \(port)).")
        fflush(stdout)
        return 0
    }

    let logFile = enableLog
        ? (NSHomeDirectory() + "/Library/Logs/sago-audio-sync-dsp.csv")
        : ""

    print("==================================================")
    print("  Sago UI - Live macOS Audio Sync Bridge (v3)")
    print("  CoreAudio Process Tap (Spotify Only) | Port: \(port)")
    print("  Press Ctrl+C to stop")
    print("==================================================")
    fflush(stdout)

    let server = BridgeServer(port: port, logPath: logFile)

    let sigQueue = DispatchQueue.global(qos: .utility)
    let sigInt = DispatchSource.makeSignalSource(signal: SIGINT, queue: sigQueue)
    Darwin.signal(SIGINT, SIG_IGN)
    sigInt.setEventHandler { server.stop() }
    sigInt.resume()

    let sigTerm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: sigQueue)
    Darwin.signal(SIGTERM, SIG_IGN)
    sigTerm.setEventHandler { server.stop() }
    sigTerm.resume()

    let code = server.run()
    sigInt.cancel()
    sigTerm.cancel()
    if lockFd >= 0 { Darwin.close(lockFd) }
    return code
}

exit(runMain())
