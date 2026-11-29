param(
    [int]$Port = 29771,
    [switch]$CheckOnly,
    [switch]$Log
)

$ErrorActionPreference = "Stop"

$csharpCode = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace SagoAudioBridge
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorComObject { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        [PreserveSig] int Initialize(int ShareMode, int StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
        [PreserveSig] int GetBufferSize(out uint pNumBufferFrames);
        [PreserveSig] int GetStreamLatency(out long phnsLatency);
        [PreserveSig] int GetCurrentPadding(out uint pNumPaddingFrames);
        [PreserveSig] int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
        [PreserveSig] int GetMixFormat(out IntPtr ppDeviceFormat);
        [PreserveSig] int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr eventHandle);
        [PreserveSig] int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
    }

    [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
        [PreserveSig] int ReleaseBuffer(uint NumFramesRead);
        [PreserveSig] int GetNextPacketSize(out uint pNumFramesInNextPacket);
    }

    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IActivateAudioInterfaceAsyncOperation
    {
        [PreserveSig] int GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
    }

    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IActivateAudioInterfaceCompletionHandler
    {
        [PreserveSig] int ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation);
    }

    [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAgileObject { }

    internal sealed class ActivationHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        public readonly ManualResetEventSlim Done = new ManualResetEventSlim(false);
        public int ResultHr = -1;
        public IAudioClient Client = null;

        public int ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation)
        {
            try
            {
                object iface;
                int hr = activateOperation.GetActivateResult(out ResultHr, out iface);
                if (hr == 0 && ResultHr == 0 && iface != null)
                {
                    Client = (IAudioClient)iface;
                }
            }
            catch (Exception)
            {
                ResultHr = -1;
            }
            finally
            {
                Done.Set();
            }
            return 0;
        }
    }

    internal static class NativeWin32
    {
        public const string VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK = "VAD\\Process_Loopback";
        public const uint TH32CS_SNAPPROCESS = 0x00000002;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PROCESSENTRY32W
        {
            public uint dwSize;
            public uint cntUsage;
            public uint th32ProcessID;
            public IntPtr th32DefaultHeapID;
            public uint th32ModuleID;
            public uint cntThreads;
            public uint th32ParentProcessID;
            public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string szExeFile;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct WAVEFORMATEX
        {
            public ushort wFormatTag;
            public ushort nChannels;
            public uint nSamplesPerSec;
            public uint nAvgBytesPerSec;
            public ushort nBlockAlign;
            public ushort wBitsPerSample;
            public ushort cbSize;
        }

        [DllImport("mmdevapi.dll", ExactSpelling = true, PreserveSig = true)]
        public static extern int ActivateAudioInterfaceAsync(
            [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
            ref Guid riid,
            IntPtr activationParams,
            IActivateAudioInterfaceCompletionHandler completionHandler,
            out IActivateAudioInterfaceAsyncOperation activationOperation);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr hObject);

        public static uint FindSpotifyRootPid()
        {
            IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return 0;
            try
            {
                var spotifyPids = new List<uint>();
                var spotifySet = new HashSet<uint>();
                var parentOf = new Dictionary<uint, uint>();
                var childCount = new Dictionary<uint, int>();

                var entry = new PROCESSENTRY32W();
                entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                if (Process32FirstW(snap, ref entry))
                {
                    do
                    {
                        if (string.Equals(entry.szExeFile, "Spotify.exe", StringComparison.OrdinalIgnoreCase))
                        {
                            spotifyPids.Add(entry.th32ProcessID);
                            spotifySet.Add(entry.th32ProcessID);
                            parentOf[entry.th32ProcessID] = entry.th32ParentProcessID;
                        }
                    } while (Process32NextW(snap, ref entry));
                }

                if (spotifyPids.Count == 0) return 0;

                foreach (uint pid in spotifyPids)
                {
                    uint ppid;
                    if (parentOf.TryGetValue(pid, out ppid) && spotifySet.Contains(ppid))
                    {
                        int cur;
                        childCount.TryGetValue(ppid, out cur);
                        childCount[ppid] = cur + 1;
                    }
                }

                // Prefer the root Spotify.exe with the most Spotify child processes (main CEF browser process)
                // and a visible window handle, avoiding orphaned crashpad handlers or launcher stubs.
                uint bestPid = spotifyPids[0];
                int bestScore = int.MinValue;
                foreach (uint pid in spotifyPids)
                {
                    uint ppid;
                    bool isRoot = !parentOf.TryGetValue(pid, out ppid) || !spotifySet.Contains(ppid);
                    int kids;
                    childCount.TryGetValue(pid, out kids);

                    int score = (isRoot ? 1000 : 0) + kids * 100;
                    if (isRoot)
                    {
                        try
                        {
                            using (var p = Process.GetProcessById((int)pid))
                            {
                                if (p.MainWindowHandle != IntPtr.Zero) score += 250;
                            }
                        }
                        catch { }
                    }

                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestPid = pid;
                    }
                }
                return bestPid;
            }
            finally
            {
                CloseHandle(snap);
            }
        }

        public static IAudioClient ActivateProcessLoopback(uint targetPid, out int hrOut)
        {
            hrOut = -1;
            if (targetPid == 0) return null;

            // AUDIOCLIENT_ACTIVATION_PARAMS: ActivationType=1 (PROCESS_LOOPBACK), TargetProcessId, Mode=0 (INCLUDE_TARGET_PROCESS_TREE)
            byte[] paramsBytes = new byte[12];
            BitConverter.GetBytes((uint)1).CopyTo(paramsBytes, 0);
            BitConverter.GetBytes(targetPid).CopyTo(paramsBytes, 4);
            BitConverter.GetBytes((uint)0).CopyTo(paramsBytes, 8);

            IntPtr pBlobData = Marshal.AllocHGlobal(paramsBytes.Length);
            IntPtr pPropVar = Marshal.AllocHGlobal(24);
            IActivateAudioInterfaceAsyncOperation op = null;

            try
            {
                Marshal.Copy(paramsBytes, 0, pBlobData, paramsBytes.Length);

                // Zero and populate PROPVARIANT (VT_BLOB = 65)
                byte[] pv = new byte[24];
                Marshal.Copy(pv, 0, pPropVar, 24);
                Marshal.WriteInt16(pPropVar, 0, 65); // VT_BLOB
                Marshal.WriteInt32(pPropVar, 8, paramsBytes.Length); // blob.cbSize
                int ptrOffset = IntPtr.Size == 8 ? 16 : 12;
                Marshal.WriteIntPtr(pPropVar, ptrOffset, pBlobData);

                var handler = new ActivationHandler();
                Guid iid = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
                int hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, ref iid, pPropVar, handler, out op);
                hrOut = hr;
                if (hr != 0) return null;

                if (!handler.Done.Wait(2500))
                {
                    hrOut = unchecked((int)0x800705B4); // ERROR_TIMEOUT
                    return null;
                }
                hrOut = handler.ResultHr;
                return handler.Client;
            }
            finally
            {
                if (op != null) { try { Marshal.ReleaseComObject(op); } catch { } }
                Marshal.FreeHGlobal(pBlobData);
                Marshal.FreeHGlobal(pPropVar);
            }
        }
    }

    public sealed class BridgeServer
    {
        private const int FFT_SIZE = 1024;
        private const int HALF_FFT = FFT_SIZE / 2;
        private const int BAND_COUNT = 16;
        private const int AUDCLNT_SHAREMODE_SHARED = 0;
        private const int AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000;
        private const uint AUDCLNT_BUFFERFLAGS_SILENT = 0x2;
        private const int CLSCTX_ALL = 23;

        private static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        private static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
        private static readonly Guid KSDATAFORMAT_SUBTYPE_IEEE_FLOAT = new Guid("00000003-0000-0010-8000-00aa00389b71");

        private readonly int _port;
        private readonly string _logPath;
        private volatile bool _running = true;
        private readonly object _clientLock = new object();
        private readonly List<TcpClient> _wsClients = new List<TcpClient>();
        private readonly List<TcpClient> _sseClients = new List<TcpClient>();
        private TcpListener _listenerV4;
        private TcpListener _listenerV6;

        private readonly object _stateLock = new object();
        private double _stSub, _stBass, _stMid, _stHigh, _stEnergy, _stDb;
        private double _latchedKick, _latchedSnare, _latchedPiano, _latchedDrop;
        private readonly double[] _stBands = new double[BAND_COUNT];
        private long _lastHttpPollTick = -10000;
        private bool _httpAnnounced = false;
        private readonly Stopwatch _clock = Stopwatch.StartNew();

        private readonly double[] _win = new double[FFT_SIZE];
        private readonly double[] _fftRe = new double[FFT_SIZE];
        private readonly double[] _fftIm = new double[FFT_SIZE];
        private readonly float[] _ring = new float[FFT_SIZE];
        private readonly double[] _curMag = new double[HALF_FFT];
        private readonly double[] _prevMag = new double[HALF_FFT];
        private readonly double[] _bands = new double[BAND_COUNT];
        private readonly ManualResetEventSlim _wakeAudio = new ManualResetEventSlim(false);
        private int _ringPos = 0;

        public BridgeServer(int port, string logPath)
        {
            _port = port;
            _logPath = logPath;
            for (int i = 0; i < FFT_SIZE; i++)
            {
                double x = (double)i / (FFT_SIZE - 1);
                double hann = 0.5 * (1.0 - Math.Cos(2.0 * Math.PI * x));
                _win[i] = hann * (0.65 + 0.70 * x);
            }
        }

        public static string TestWasapiDevice()
        {
            string result = "";
            Thread t = new Thread(() =>
            {
                uint spid = NativeWin32.FindSpotifyRootPid();
                if (spid > 0)
                {
                    int hr;
                    IAudioClient procClient = NativeWin32.ActivateProcessLoopback(spid, out hr);
                    if (procClient != null)
                    {
                        IntPtr pFmt = IntPtr.Zero;
                        try
                        {
                            var wfx = new NativeWin32.WAVEFORMATEX
                            {
                                wFormatTag = 3,
                                nChannels = 2,
                                nSamplesPerSec = 48000,
                                wBitsPerSample = 32,
                                nBlockAlign = 8,
                                nAvgBytesPerSec = 384000,
                                cbSize = 0
                            };
                            pFmt = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeWin32.WAVEFORMATEX)));
                            Marshal.StructureToPtr(wfx, pFmt, false);
                            int initHr = procClient.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 400000, 0, pFmt, IntPtr.Zero);
                            if (initHr == 0)
                            {
                                result = string.Format(CultureInfo.InvariantCulture,
                                    "OK [SPOTIFY-ONLY PROCESS LOOPBACK]: PID={0}, 48000Hz, 2ch, 32-bit Float", spid);
                                return;
                            }
                            result = "WARN: ProcessLoopback Initialize hr=0x" + initHr.ToString("X8") + " -> testing fallback... ";
                        }
                        finally
                        {
                            if (pFmt != IntPtr.Zero) Marshal.FreeHGlobal(pFmt);
                            Marshal.ReleaseComObject(procClient);
                        }
                    }
                    else
                    {
                        result = "WARN: ProcessLoopback PID=" + spid + " hr=0x" + hr.ToString("X8") + " -> testing fallback... ";
                    }
                }
                else
                {
                    result = "INFO: Spotify.exe is not running -> ";
                }

                IMMDeviceEnumerator enumerator = null;
                IMMDevice device = null;
                IAudioClient client = null;
                IntPtr pFormat = IntPtr.Zero;
                try
                {
                    enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
                    int hr = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
                    if (hr != 0 || device == null) { result += "ERR: Default render device not found"; return; }
                    Guid iid = IID_IAudioClient;
                    object obj;
                    hr = device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out obj);
                    if (hr != 0 || obj == null) { result += "ERR: Activate failed"; return; }
                    client = (IAudioClient)obj;
                    hr = client.GetMixFormat(out pFormat);
                    if (hr != 0 || pFormat == IntPtr.Zero) { result += "ERR: GetMixFormat failed"; return; }
                    ushort ch = (ushort)Marshal.ReadInt16(pFormat, 2);
                    int sr = Marshal.ReadInt32(pFormat, 4);
                    ushort bits = (ushort)Marshal.ReadInt16(pFormat, 14);
                    result += string.Format(CultureInfo.InvariantCulture, "OK [DEVICE FALLBACK]: {0}Hz, {1}ch, {2}-bit", sr, ch, bits);
                }
                finally
                {
                    if (pFormat != IntPtr.Zero) Marshal.FreeCoTaskMem(pFormat);
                    if (client != null) Marshal.ReleaseComObject(client);
                    if (device != null) Marshal.ReleaseComObject(device);
                    if (enumerator != null) Marshal.ReleaseComObject(enumerator);
                }
            });
            t.SetApartmentState(ApartmentState.MTA);
            t.Start();
            t.Join();
            return result;
        }

        public void Stop()
        {
            _running = false;
            try { _wakeAudio.Set(); } catch { }
            try { if (_listenerV4 != null) _listenerV4.Stop(); } catch { }
            try { if (_listenerV6 != null) _listenerV6.Stop(); } catch { }
            lock (_clientLock)
            {
                foreach (var c in _wsClients) { try { c.Close(); } catch { } }
                foreach (var c in _sseClients) { try { c.Close(); } catch { } }
                _wsClients.Clear();
                _sseClients.Clear();
            }
        }

        public void Run()
        {
            _listenerV4 = new TcpListener(IPAddress.Loopback, _port);
            _listenerV4.Start();
            StartAcceptThread(_listenerV4);

            try
            {
                _listenerV6 = new TcpListener(IPAddress.IPv6Loopback, _port);
                _listenerV6.Start();
                StartAcceptThread(_listenerV6);
            }
            catch { }

            Thread audioThread = new Thread(AudioLoop);
            audioThread.SetApartmentState(ApartmentState.MTA);
            audioThread.IsBackground = true;
            audioThread.Start();

            while (_running)
            {
                Thread.Sleep(250);
            }
        }

        private void StartAcceptThread(TcpListener listener)
        {
            Thread acceptThread = new Thread(() =>
            {
                while (_running)
                {
                    try
                    {
                        TcpClient client = listener.AcceptTcpClient();
                        client.NoDelay = true;
                        client.SendBufferSize = 4096;
                        client.SendTimeout = 500;
                        Thread t = new Thread(() => HandleClient(client));
                        t.IsBackground = true;
                        t.Start();
                    }
                    catch
                    {
                        if (!_running) break;
                        Thread.Sleep(100);
                    }
                }
            });
            acceptThread.IsBackground = true;
            acceptThread.Start();
        }

        private static bool IsAllowedOrigin(string origin)
        {
            if (string.IsNullOrEmpty(origin)) return true;
            string o = origin.Trim().ToLowerInvariant();
            if (o == "null") return true;
            if (o.StartsWith("https://xpui.app.spotify.com") ||
                o.StartsWith("https://open.spotify.com") ||
                o.StartsWith("sp://") ||
                o.StartsWith("app://") ||
                o.StartsWith("file://") ||
                o.StartsWith("http://127.0.0.1") ||
                o.StartsWith("http://localhost") ||
                o.StartsWith("https://127.0.0.1") ||
                o.StartsWith("https://localhost"))
            {
                return true;
            }
            return false;
        }

        private static byte[] BuildWsTextFrame(string payload)
        {
            byte[] data = Encoding.UTF8.GetBytes(payload);
            byte[] wsFrame;
            if (data.Length < 126)
            {
                wsFrame = new byte[2 + data.Length];
                wsFrame[0] = 0x81;
                wsFrame[1] = (byte)data.Length;
                Buffer.BlockCopy(data, 0, wsFrame, 2, data.Length);
            }
            else
            {
                wsFrame = new byte[4 + data.Length];
                wsFrame[0] = 0x81;
                wsFrame[1] = 126;
                wsFrame[2] = (byte)((data.Length >> 8) & 0xFF);
                wsFrame[3] = (byte)(data.Length & 0xFF);
                Buffer.BlockCopy(data, 0, wsFrame, 4, data.Length);
            }
            return wsFrame;
        }

        private void HandleClient(TcpClient client)
        {
            try
            {
                NetworkStream stream = client.GetStream();
                stream.ReadTimeout = 3000;
                byte[] buf = new byte[4096];
                int read = stream.Read(buf, 0, buf.Length);
                if (read <= 0) { client.Close(); return; }

                string req = Encoding.UTF8.GetString(buf, 0, read);
                string[] lines = req.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                if (lines.Length == 0) { client.Close(); return; }

                string firstLine = lines[0];
                string wsKey = null;
                string origin = null;
                foreach (string line in lines)
                {
                    if (line.StartsWith("Sec-WebSocket-Key:", StringComparison.OrdinalIgnoreCase))
                    {
                        wsKey = line.Substring("Sec-WebSocket-Key:".Length).Trim();
                    }
                    else if (line.StartsWith("Origin:", StringComparison.OrdinalIgnoreCase))
                    {
                        origin = line.Substring("Origin:".Length).Trim();
                    }
                }

                if (!IsAllowedOrigin(origin))
                {
                    byte[] forbid = Encoding.ASCII.GetBytes("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    stream.Write(forbid, 0, forbid.Length);
                    stream.Flush();
                    client.Close();
                    return;
                }

                string corsOrigin = string.IsNullOrEmpty(origin) ? "https://xpui.app.spotify.com" : origin;

                if (!string.IsNullOrEmpty(wsKey))
                {
                    string accept;
                    using (SHA1 sha1 = SHA1.Create())
                    {
                        byte[] hash = sha1.ComputeHash(Encoding.ASCII.GetBytes(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
                        accept = Convert.ToBase64String(hash);
                    }
                    string response =
                        "HTTP/1.1 101 Switching Protocols\r\n" +
                        "Upgrade: websocket\r\n" +
                        "Connection: Upgrade\r\n" +
                        "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
                    byte[] respBytes = Encoding.ASCII.GetBytes(response);
                    byte[] helloFrame = BuildWsTextFrame(SnapshotStateJson());
                    byte[] combinedWs = new byte[respBytes.Length + helloFrame.Length];
                    Buffer.BlockCopy(respBytes, 0, combinedWs, 0, respBytes.Length);
                    Buffer.BlockCopy(helloFrame, 0, combinedWs, respBytes.Length, helloFrame.Length);
                    stream.Write(combinedWs, 0, combinedWs.Length);
                    stream.Flush();

                    int count;
                    lock (_clientLock)
                    {
                        _wsClients.Add(client);
                        count = _wsClients.Count;
                    }
                    _wakeAudio.Set();
                    Console.WriteLine("[Sago Audio Sync] Spotify connected [WS] (clients: " + count + ")");
                    return;
                }

                if (firstLine.StartsWith("OPTIONS ", StringComparison.OrdinalIgnoreCase))
                {
                    string optResp =
                        "HTTP/1.1 204 No Content\r\n" +
                        "Access-Control-Allow-Origin: " + corsOrigin + "\r\n" +
                        "Vary: Origin\r\n" +
                        "Access-Control-Allow-Methods: GET, OPTIONS\r\n" +
                        "Access-Control-Allow-Headers: *\r\n" +
                        "Access-Control-Allow-Private-Network: true\r\n" +
                        "Connection: close\r\n\r\n";
                    byte[] ob = Encoding.ASCII.GetBytes(optResp);
                    stream.Write(ob, 0, ob.Length);
                    stream.Flush();
                    client.Close();
                    return;
                }

                if (firstLine.IndexOf(" /events", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    string initJson = SnapshotStateJson();
                    string sseResp =
                        "HTTP/1.1 200 OK\r\n" +
                        "Content-Type: text/event-stream\r\n" +
                        "Cache-Control: no-cache\r\n" +
                        "Connection: keep-alive\r\n" +
                        "Access-Control-Allow-Origin: " + corsOrigin + "\r\n" +
                        "Vary: Origin\r\n" +
                        "Access-Control-Allow-Private-Network: true\r\n\r\n" +
                        "data: " + initJson + "\n\n";
                    byte[] sb = Encoding.UTF8.GetBytes(sseResp);
                    stream.Write(sb, 0, sb.Length);
                    stream.Flush();

                    int count;
                    lock (_clientLock)
                    {
                        _sseClients.Add(client);
                        count = _sseClients.Count;
                    }
                    _wakeAudio.Set();
                    Console.WriteLine("[Sago Audio Sync] Spotify connected [SSE] (clients: " + count + ")");
                    return;
                }

                _wakeAudio.Set();
                string json = ConsumeLatchedStateJson();
                if (!_httpAnnounced)
                {
                    _httpAnnounced = true;
                    Console.WriteLine("[Sago Audio Sync] Spotify connected [HTTP/Cosmos]");
                }
                byte[] body = Encoding.UTF8.GetBytes(json);
                string header =
                    "HTTP/1.1 200 OK\r\n" +
                    "Content-Type: application/json\r\n" +
                    "Content-Length: " + body.Length + "\r\n" +
                    "Cache-Control: no-store\r\n" +
                    "Access-Control-Allow-Origin: " + corsOrigin + "\r\n" +
                    "Vary: Origin\r\n" +
                    "Access-Control-Allow-Private-Network: true\r\n" +
                    "Connection: close\r\n\r\n";
                byte[] hb = Encoding.ASCII.GetBytes(header);
                byte[] combinedHttp = new byte[hb.Length + body.Length];
                Buffer.BlockCopy(hb, 0, combinedHttp, 0, hb.Length);
                Buffer.BlockCopy(body, 0, combinedHttp, hb.Length, body.Length);
                stream.Write(combinedHttp, 0, combinedHttp.Length);
                stream.Flush();
                client.Close();
            }
            catch
            {
                try { client.Close(); } catch { }
            }
        }

        private string SnapshotStateJson()
        {
            lock (_stateLock)
            {
                return FormatJson(_stSub, _stBass, _stMid, _stHigh, _stEnergy, 0, 0, 0, 0, _stDb, _stBands, _clock.ElapsedMilliseconds);
            }
        }

        private string ConsumeLatchedStateJson()
        {
            lock (_stateLock)
            {
                _lastHttpPollTick = _clock.ElapsedMilliseconds;
                string json = FormatJson(_stSub, _stBass, _stMid, _stHigh, _stEnergy, _latchedKick, _latchedSnare, _latchedPiano, _latchedDrop, _stDb, _stBands, _clock.ElapsedMilliseconds);
                _latchedKick = 0;
                _latchedSnare = 0;
                _latchedPiano = 0;
                _latchedDrop = 0;
                return json;
            }
        }

        private void UpdateState(double sub, double bass, double mid, double high, double energy, double kick, double snare, double piano, double drop, double db, double[] bArr)
        {
            lock (_stateLock)
            {
                _stSub = sub;
                _stBass = bass;
                _stMid = mid;
                _stHigh = high;
                _stEnergy = energy;
                _stDb = db;
                if (kick > _latchedKick) _latchedKick = kick;
                if (snare > _latchedSnare) _latchedSnare = snare;
                if (piano > _latchedPiano) _latchedPiano = piano;
                if (drop > _latchedDrop) _latchedDrop = drop;
                if (bArr != null)
                {
                    for (int i = 0; i < BAND_COUNT; i++) _stBands[i] = bArr[i];
                }
                else
                {
                    for (int i = 0; i < BAND_COUNT; i++) _stBands[i] = 0;
                }
            }
        }

        private static string FormatJson(double sub, double bass, double mid, double high, double energy, double kick, double snare, double piano, double drop, double db, double[] bArr, long ts)
        {
            var sb = new StringBuilder(240);
            sb.Append("{\"t\":").Append(ts)
              .Append(",\"db\":").Append(db.ToString("0.0", CultureInfo.InvariantCulture))
              .Append(",\"s\":").Append(sub.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"b\":").Append(bass.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"m\":").Append(mid.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"h\":").Append(high.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"e\":").Append(energy.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"k\":").Append(kick.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"n\":").Append(snare.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"p\":").Append(piano.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"d\":").Append(drop.ToString("0.000", CultureInfo.InvariantCulture))
              .Append(",\"v\":[");
            for (int b = 0; b < BAND_COUNT; b++)
            {
                if (b > 0) sb.Append(',');
                sb.Append((bArr != null ? bArr[b] : 0.0).ToString("0.00", CultureInfo.InvariantCulture));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private void Broadcast(string payload)
        {
            byte[] wsFrame = BuildWsTextFrame(payload);

            byte[] sseFrame = null;
            lock (_clientLock)
            {
                if (_sseClients.Count > 0)
                {
                    sseFrame = Encoding.UTF8.GetBytes("data: " + payload + "\n\n");
                }
                SendToList(_wsClients, wsFrame, true);
                if (sseFrame != null) SendToList(_sseClients, sseFrame, false);
            }
        }

        private static void SendToList(List<TcpClient> list, byte[] frame, bool isWs)
        {
            if (list.Count == 0) return;
            List<TcpClient> dead = null;
            for (int i = 0; i < list.Count; i++)
            {
                TcpClient c = list[i];
                try
                {
                    if (!c.Connected) throw new IOException("closed");
                    if (c.Client.Poll(0, SelectMode.SelectRead) && c.Client.Available == 0) throw new IOException("eof");
                    NetworkStream ns = c.GetStream();
                    if (isWs && ns.DataAvailable)
                    {
                        byte[] drain = new byte[256];
                        int n = ns.Read(drain, 0, drain.Length);
                        if (n <= 0) throw new IOException("eof");
                        int opcode = drain[0] & 0x0F;
                        if (opcode == 0x08) throw new IOException("close");
                        if (opcode == 0x09 && c.Client.Poll(0, SelectMode.SelectWrite))
                        {
                            byte[] pong = new byte[] { 0x8A, 0x00 };
                            ns.Write(pong, 0, pong.Length);
                        }
                    }
                    if (c.Client.Poll(0, SelectMode.SelectWrite))
                    {
                        ns.Write(frame, 0, frame.Length);
                    }
                }
                catch
                {
                    if (dead == null) dead = new List<TcpClient>();
                    dead.Add(c);
                }
            }
            if (dead != null)
            {
                foreach (var dc in dead)
                {
                    list.Remove(dc);
                    try { dc.Close(); } catch { }
                }
            }
        }

        private void AudioLoop()
        {
            double agcPeak = 0.14;
            double refRms = 0.06;

            double bassFluxMean = 0.035;
            double midFluxMean = 0.030;
            double highMidFluxMean = 0.025;

            double lp1 = 0.0, lp2 = 0.0;
            double tdBassEnv = 0.0;
            double tdBassFastMean = 0.02;

            double slowRms3s = 0.06;
            double slowSub3s = 0.05;
            double fastRms = 0.04;

            long lastKickTick = -1000;
            long lastSnareTick = -1000;
            long lastPianoTick = -1000;
            long lastDropTick = -5000;
            long lastAudioTick = 0;
            long lastLogTick = 0;
            long lastSilentBroadcastTick = 0;

            StreamWriter logWriter = null;
            if (!string.IsNullOrEmpty(_logPath))
            {
                try
                {
                    logWriter = new StreamWriter(_logPath, false, Encoding.UTF8);
                    logWriter.AutoFlush = true;
                    logWriter.WriteLine("time_ms,db,rms,sub,bass,mid,high,kick,snare,piano,drop,agcPeak");
                }
                catch { logWriter = null; }
            }

            try
            {
                while (_running)
                {
                    IMMDeviceEnumerator enumerator = null;
                    IMMDevice device = null;
                    IAudioClient audioClient = null;
                    IAudioCaptureClient captureClient = null;
                    IntPtr pCoTaskFormat = IntPtr.Zero;
                    IntPtr pHGlobalFormat = IntPtr.Zero;

                    bool usingProcessLoopback = false;
                    uint lockedSpotifyPid = 0;

                    try
                    {
                        ushort channels = 2;
                        int sampleRate = 48000;
                        ushort blockAlign = 8;
                        ushort bitsPerSample = 32;
                        bool isFloat = true;

                        // Zero-CPU idle sleep while Spotify is closed (wakes instantly on WS/SSE connect!)
                        uint spid = NativeWin32.FindSpotifyRootPid();
                        if (spid == 0)
                        {
                            UpdateState(0, 0, 0, 0, 0, 0, 0, 0, 0, -120.0, null);
                            bool anyClients;
                            lock (_clientLock) { anyClients = (_wsClients.Count > 0 || _sseClients.Count > 0); }
                            if (anyClients)
                            {
                                Broadcast(FormatJson(0, 0, 0, 0, 0, 0, 0, 0, 0, -120.0, null, _clock.ElapsedMilliseconds));
                            }
                            _wakeAudio.Reset();
                            _wakeAudio.Wait(anyClients ? 450 : 1200);
                            continue;
                        }

                        // Priority 1: TRUE Spotify.exe-only Process Loopback (Win10 20348+ / Win11)
                        {
                            int actHr;
                            IAudioClient procClient = NativeWin32.ActivateProcessLoopback(spid, out actHr);
                            if (procClient != null)
                            {
                                var wfx = new NativeWin32.WAVEFORMATEX
                                {
                                    wFormatTag = 3,
                                    nChannels = 2,
                                    nSamplesPerSec = 48000,
                                    wBitsPerSample = 32,
                                    nBlockAlign = 8,
                                    nAvgBytesPerSec = 384000,
                                    cbSize = 0
                                };
                                pHGlobalFormat = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeWin32.WAVEFORMATEX)));
                                Marshal.StructureToPtr(wfx, pHGlobalFormat, false);

                                int initHr = procClient.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 400000, 0, pHGlobalFormat, IntPtr.Zero);
                                if (initHr == 0)
                                {
                                    audioClient = procClient;
                                    usingProcessLoopback = true;
                                    lockedSpotifyPid = spid;
                                }
                                else
                                {
                                    Marshal.ReleaseComObject(procClient);
                                }
                            }
                        }

                        // Priority 2: Graceful fallback to Default Device Loopback (older Windows or Spotify not running yet)
                        if (audioClient == null)
                        {
                            enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
                            int hr = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
                            if (hr != 0 || device == null) { Thread.Sleep(1000); continue; }

                            Guid iidClient = IID_IAudioClient;
                            object clientObj;
                            hr = device.Activate(ref iidClient, CLSCTX_ALL, IntPtr.Zero, out clientObj);
                            if (hr != 0 || clientObj == null) { Thread.Sleep(1000); continue; }
                            audioClient = (IAudioClient)clientObj;

                            hr = audioClient.GetMixFormat(out pCoTaskFormat);
                            if (hr != 0 || pCoTaskFormat == IntPtr.Zero) { Thread.Sleep(1000); continue; }

                            ushort formatTag = (ushort)Marshal.ReadInt16(pCoTaskFormat, 0);
                            channels = (ushort)Marshal.ReadInt16(pCoTaskFormat, 2);
                            sampleRate = Marshal.ReadInt32(pCoTaskFormat, 4);
                            blockAlign = (ushort)Marshal.ReadInt16(pCoTaskFormat, 12);
                            bitsPerSample = (ushort)Marshal.ReadInt16(pCoTaskFormat, 14);
                            isFloat = (formatTag == 3);
                            if (formatTag == 0xFFFE)
                            {
                                byte[] subBytes = new byte[16];
                                Marshal.Copy(IntPtr.Add(pCoTaskFormat, 24), subBytes, 0, 16);
                                Guid subGuid = new Guid(subBytes);
                                isFloat = (subGuid == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT);
                            }

                            hr = audioClient.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 400000, 0, pCoTaskFormat, IntPtr.Zero);
                            if (hr != 0) { Thread.Sleep(1000); continue; }
                        }

                        Guid iidCap = IID_IAudioCaptureClient;
                        object capObj;
                        int capHr = audioClient.GetService(ref iidCap, out capObj);
                        if (capHr != 0 || capObj == null) { Thread.Sleep(1000); continue; }
                        captureClient = (IAudioCaptureClient)capObj;

                        int startHr = audioClient.Start();
                        if (startHr != 0) { Thread.Sleep(1000); continue; }

                        double lpAlpha = 1.0 - Math.Exp(-2.0 * Math.PI * 125.0 / Math.Max(8000, sampleRate));

                        // Precompute frequency bin and 16-band boundaries ONCE per audio session (zero per-frame log/exp)
                        double hzPerBin = (double)sampleRate / FFT_SIZE;
                        int bSubEnd = ClampInt((int)Math.Round(95.0 / hzPerBin), 1, HALF_FFT - 1);
                        int bBassEnd = ClampInt((int)Math.Round(210.0 / hzPerBin), bSubEnd + 1, HALF_FFT - 1);
                        int bPianoStart = ClampInt((int)Math.Round(220.0 / hzPerBin), 1, HALF_FFT - 1);
                        int bPianoEnd = ClampInt((int)Math.Round(1800.0 / hzPerBin), bPianoStart + 1, HALF_FFT - 1);
                        int bSnareStart = ClampInt((int)Math.Round(900.0 / hzPerBin), 1, HALF_FFT - 1);
                        int bSnareEnd = ClampInt((int)Math.Round(4200.0 / hzPerBin), bSnareStart + 1, HALF_FFT - 1);
                        int bHighStart = ClampInt((int)Math.Round(3600.0 / hzPerBin), 1, HALF_FFT - 1);
                        int bHighEnd = ClampInt((int)Math.Round(14000.0 / hzPerBin), bHighStart + 1, HALF_FFT - 1);

                        int[] bandStart = new int[BAND_COUNT];
                        int[] bandEnd = new int[BAND_COUNT];
                        double minLog = Math.Log(38.0);
                        double maxLog = Math.Log(13500.0);
                        for (int b = 0; b < BAND_COUNT; b++)
                        {
                            double f0 = Math.Exp(minLog + (maxLog - minLog) * b / BAND_COUNT);
                            double f1 = Math.Exp(minLog + (maxLog - minLog) * (b + 1) / BAND_COUNT);
                            bandStart[b] = ClampInt((int)Math.Round(f0 / hzPerBin), 1, HALF_FFT - 1);
                            bandEnd[b] = ClampInt((int)Math.Round(f1 / hzPerBin), bandStart[b], HALF_FFT - 1);
                        }
                        uint fallbackObservedPid = spid;

                        if (usingProcessLoopback)
                        {
                            Console.WriteLine(string.Format(CultureInfo.InvariantCulture,
                                "[Sago Audio Sync] ISOLATED MODE: Capturing Spotify.exe only (PID={0}) | {1}Hz, {2}ch, 32-bit Float",
                                lockedSpotifyPid, sampleRate, channels));
                        }
                        else
                        {
                            Console.WriteLine(string.Format(CultureInfo.InvariantCulture,
                                "[Sago Audio Sync] Device WASAPI Loopback (fallback): {0}Hz, {1}ch, {2}-bit ({3})",
                                sampleRate, channels, bitsPerSample, isFloat ? "Float" : "PCM"));
                        }

                        byte[] copyBuf = new byte[65536];
                        long lastPidCheckMs = _clock.ElapsedMilliseconds;

                        while (_running)
                        {
                            long nowMsLoop = _clock.ElapsedMilliseconds;
                            // Every 2.5s check if Spotify restarted or just launched (to lock/re-lock onto Spotify PID!)
                            if (nowMsLoop - lastPidCheckMs > 2500)
                            {
                                lastPidCheckMs = nowMsLoop;
                                uint curSpid = NativeWin32.FindSpotifyRootPid();
                                if (usingProcessLoopback && curSpid != lockedSpotifyPid)
                                {
                                    Console.WriteLine(curSpid == 0
                                        ? "[Sago Audio Sync] Spotify closed, entering idle sleep..."
                                        : "[Sago Audio Sync] Spotify PID changed, re-locking...");
                                    break;
                                }
                                if (!usingProcessLoopback && (curSpid == 0 || curSpid != fallbackObservedPid))
                                {
                                    Console.WriteLine(curSpid == 0
                                        ? "[Sago Audio Sync] Spotify closed, entering idle sleep..."
                                        : "[Sago Audio Sync] Spotify PID updated, upgrading to Process Loopback...");
                                    break;
                                }
                            }

                            uint packetLen = 0;
                            int hr = captureClient.GetNextPacketSize(out packetLen);
                            if (hr != 0) break;

                            bool gotAudio = false;
                            double packetBassPeak = 0.0;

                            while (packetLen > 0)
                            {
                                IntPtr dataPtr;
                                uint frames;
                                uint flags;
                                ulong devPos, qpcPos;
                                hr = captureClient.GetBuffer(out dataPtr, out frames, out flags, out devPos, out qpcPos);
                                if (hr != 0) break;

                                try
                                {
                                    bool silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
                                    if (silent)
                                    {
                                        for (uint f = 0; f < frames; f++)
                                        {
                                            _ring[_ringPos] = 0f;
                                            _ringPos = (_ringPos + 1) & (FFT_SIZE - 1);
                                            lp1 *= 0.99;
                                            lp2 *= 0.99;
                                        }
                                    }
                                    else
                                    {
                                        int byteCount = (int)(frames * blockAlign);
                                        if (byteCount > copyBuf.Length) copyBuf = new byte[byteCount];
                                        Marshal.Copy(dataPtr, copyBuf, 0, byteCount);

                                        int bytesPerSample = bitsPerSample / 8;
                                        for (uint f = 0; f < frames; f++)
                                        {
                                            int frameOffset = (int)(f * blockAlign);
                                            float sum = 0f;
                                            for (int c = 0; c < channels; c++)
                                            {
                                                int off = frameOffset + c * bytesPerSample;
                                                if (isFloat && bitsPerSample == 32)
                                                    sum += BitConverter.ToSingle(copyBuf, off);
                                                else if (!isFloat && bitsPerSample == 16)
                                                    sum += BitConverter.ToInt16(copyBuf, off) / 32768f;
                                                else if (!isFloat && bitsPerSample == 24)
                                                {
                                                    int s24 = copyBuf[off] | (copyBuf[off + 1] << 8) | ((sbyte)copyBuf[off + 2] << 16);
                                                    sum += s24 / 8388608f;
                                                }
                                                else if (!isFloat && bitsPerSample == 32)
                                                    sum += BitConverter.ToInt32(copyBuf, off) / 2147483648f;
                                            }
                                            float mono = sum / Math.Max(1, (int)channels);
                                            _ring[_ringPos] = mono;
                                            _ringPos = (_ringPos + 1) & (FFT_SIZE - 1);

                                            lp1 += lpAlpha * (mono - lp1);
                                            lp2 += lpAlpha * (lp1 - lp2);
                                            double absLp = Math.Abs(lp2);
                                            if (absLp > packetBassPeak) packetBassPeak = absLp;
                                        }
                                        gotAudio = true;
                                    }
                                }
                                finally
                                {
                                    captureClient.ReleaseBuffer(frames);
                                }

                                hr = captureClient.GetNextPacketSize(out packetLen);
                                if (hr != 0) break;
                            }
                            if (hr != 0) break;

                            long nowMs = _clock.ElapsedMilliseconds;
                            if (gotAudio) lastAudioTick = nowMs;
                            else if (nowMs - lastAudioTick > 65)
                            {
                                for (int i = 0; i < FFT_SIZE; i++) _ring[i] *= 0.78f;
                                lp1 *= 0.78;
                                lp2 *= 0.78;
                            }

                            bool hasStreamClients;
                            lock (_clientLock) { hasStreamClients = (_wsClients.Count > 0 || _sseClients.Count > 0); }
                            bool hasHttpPoller;
                            lock (_stateLock) { hasHttpPoller = (nowMs - _lastHttpPollTick < 3000); }

                            if (hasStreamClients || hasHttpPoller || logWriter != null)
                            {
                                double recentSq = 0.0;
                                int recentN = 512;
                                int startRecent = (_ringPos - recentN + FFT_SIZE) & (FFT_SIZE - 1);
                                for (int i = 0; i < recentN; i++)
                                {
                                    float s = _ring[(startRecent + i) & (FFT_SIZE - 1)];
                                    recentSq += s * s;
                                }
                                double rms = Math.Sqrt(recentSq / recentN);
                                double db = 20.0 * Math.Log10(rms + 1e-6);

                                if (rms > 0.012)
                                {
                                    if (rms > refRms) refRms = refRms * 0.90 + rms * 0.10;
                                    else refRms = Math.Max(0.025, refRms * 0.9985 + rms * 0.0015);
                                }

                                if (db < -50.0)
                                {
                                    tdBassEnv *= 0.80;
                                    UpdateState(0, 0, 0, 0, 0, 0, 0, 0, 0, db, null);
                                    if (hasStreamClients && (nowMs - lastSilentBroadcastTick >= 140))
                                    {
                                        lastSilentBroadcastTick = nowMs;
                                        Broadcast(FormatJson(0, 0, 0, 0, 0, 0, 0, 0, 0, db, null, nowMs));
                                    }
                                    Thread.Sleep(24);
                                    continue;
                                }

                                for (int i = 0; i < FFT_SIZE; i++)
                                {
                                    float sample = _ring[(_ringPos + i) & (FFT_SIZE - 1)];
                                    _fftRe[i] = sample * _win[i];
                                    _fftIm[i] = 0.0;
                                }
                                Fft(_fftRe, _fftIm);

                                double frameMax = 0.0;
                                double rawSubSum = 0.0;
                                double rawMidSum = 0.0;

                                for (int i = 1; i < HALF_FFT; i++)
                                {
                                    double mag = Math.Sqrt(_fftRe[i] * _fftRe[i] + _fftIm[i] * _fftIm[i]) / (FFT_SIZE * 0.25);
                                    _curMag[i] = mag;
                                    if (i <= bPianoEnd && mag > frameMax) frameMax = mag;
                                    if (i <= bSubEnd) rawSubSum += mag;
                                    else if (i >= bPianoStart && i <= bPianoEnd) rawMidSum += mag;
                                }

                                double agcFloor = Math.Max(0.055, refRms * 0.95);
                                if (frameMax > agcPeak) agcPeak = agcPeak * 0.78 + frameMax * 0.22;
                                else agcPeak = Math.Max(agcFloor, agcPeak * 0.996);

                                double relToRef = rms / Math.Max(0.03, refRms);
                                double loudGate = Clamp01((db + 42.0) / 18.0) * Clamp01(relToRef * 1.15);

                                double invGain = 1.0 / Math.Max(agcFloor, agcPeak);

                                double accSub = 0, accBass = 0, accMid = 0, accHigh = 0;
                                double bassFlux = 0, pianoFlux = 0, snareFlux = 0;

                                for (int i = 1; i < HALF_FFT; i++)
                                {
                                    double weight = (i <= bBassEnd) ? 1.0 : (i <= bPianoEnd ? 1.35 : 2.1);
                                    double norm = Clamp01(_curMag[i] * invGain * weight);
                                    double diff = norm - _prevMag[i];
                                    _prevMag[i] = norm;

                                    if (i <= bSubEnd)
                                    {
                                        accSub += norm;
                                        if (diff > 0) bassFlux += diff * 1.45;
                                    }
                                    else if (i <= bBassEnd)
                                    {
                                        accBass += norm;
                                        if (diff > 0) bassFlux += diff;
                                    }
                                    if (i >= bPianoStart && i <= bPianoEnd)
                                    {
                                        accMid += norm;
                                        if (diff > 0) pianoFlux += diff;
                                    }
                                    if (i >= bSnareStart && i <= bSnareEnd)
                                    {
                                        if (diff > 0) snareFlux += diff;
                                    }
                                    if (i >= bHighStart && i <= bHighEnd)
                                    {
                                        accHigh += norm;
                                    }
                                }

                                double sub = Clamp01((accSub / Math.Max(1, bSubEnd)) * loudGate);
                                double bass = Clamp01((accBass / Math.Max(1, bBassEnd - bSubEnd)) * loudGate);
                                double mid = Clamp01((accMid / Math.Max(1, bPianoEnd - bPianoStart + 1)) * Clamp01((db + 46.0) / 16.0));
                                double high = Clamp01((accHigh / Math.Max(1, bHighEnd - bHighStart + 1)) * loudGate);

                                double tdNorm = Clamp01(packetBassPeak / Math.Max(0.06, refRms * 1.85));
                                double tdJump = tdNorm - tdBassEnv;
                                tdBassEnv = tdNorm > tdBassEnv ? tdBassEnv * 0.35 + tdNorm * 0.65 : tdBassEnv * 0.80 + tdNorm * 0.20;
                                tdBassFastMean = tdBassFastMean * 0.90 + tdBassEnv * 0.10;

                                double normBassFlux = bassFlux / Math.Max(1, bBassEnd);
                                double normPianoFlux = pianoFlux / Math.Max(1, bPianoEnd - bPianoStart + 1);
                                double normSnareFlux = snareFlux / Math.Max(1, bSnareEnd - bSnareStart + 1);

                                bassFluxMean = Math.Max(0.018, bassFluxMean * 0.89 + normBassFlux * 0.11);
                                midFluxMean = Math.Max(0.016, midFluxMean * 0.89 + normPianoFlux * 0.11);
                                highMidFluxMean = Math.Max(0.014, highMidFluxMean * 0.89 + normSnareFlux * 0.11);

                                double rawSubAvg = rawSubSum / Math.Max(1, bSubEnd);
                                double rawMidAvg = rawMidSum / Math.Max(1, bPianoEnd - bPianoStart + 1);
                                double bassDominance = rawSubAvg / Math.Max(0.002, rawSubAvg + rawMidAvg * 0.85);

                                double energy = Clamp01((sub * 0.34 + bass * 0.30 + mid * 0.24 + high * 0.12) * Math.Max(0.35, loudGate));
                                fastRms = fastRms * 0.65 + rms * 0.35;
                                slowRms3s = Math.Max(0.015, slowRms3s * 0.993 + rms * 0.007);
                                slowSub3s = slowSub3s * 0.993 + sub * 0.007;

                                double kick = 0.0;
                                double snare = 0.0;
                                double piano = 0.0;
                                double drop = 0.0;

                                double bassEnergy = sub * 0.60 + bass * 0.40;

                                bool tdPunch = tdJump > 0.16 && tdNorm > tdBassFastMean * 1.48 && tdNorm > 0.32 && bassEnergy > 0.30;
                                bool fftPunch = normBassFlux > bassFluxMean * 1.58 + 0.030 && bassEnergy > 0.32;
                                if ((tdPunch || fftPunch) &&
                                    db > -20.5 &&
                                    loudGate > 0.48 &&
                                    bassDominance > 0.36 &&
                                    (nowMs - lastKickTick) > 105 &&
                                    (nowMs - lastSnareTick) > 55)
                                {
                                    lastKickTick = nowMs;
                                    double ratio = Math.Max(normBassFlux / Math.Max(0.04, bassFluxMean * 2.25), tdJump * 2.1);
                                    kick = Clamp01((ratio * 0.42 + bassEnergy * 0.58) * loudGate);
                                    if (kick < 0.34) kick = 0.34;
                                }

                                if (kick == 0.0 &&
                                    normSnareFlux > highMidFluxMean * 1.75 + 0.025 &&
                                    db > -26.0 &&
                                    loudGate > 0.40 &&
                                    (nowMs - lastSnareTick) > 130 &&
                                    (nowMs - lastKickTick) > 55)
                                {
                                    lastSnareTick = nowMs;
                                    snare = Clamp01((normSnareFlux / Math.Max(0.04, highMidFluxMean * 2.35)) * 0.72 * loudGate);
                                    if (snare < 0.30) snare = 0.30;
                                }

                                if (kick == 0.0 &&
                                    snare == 0.0 &&
                                    normPianoFlux > midFluxMean * 1.55 + 0.017 &&
                                    mid > 0.12 &&
                                    db > -40.0 &&
                                    (nowMs - lastPianoTick) > 130 &&
                                    (nowMs - lastKickTick) > 180)
                                {
                                    lastPianoTick = nowMs;
                                    double softScale = Clamp01((db + 40.0) / 22.0);
                                    piano = Clamp01((normPianoFlux / Math.Max(0.032, midFluxMean * 2.25)) * 0.62 * softScale + mid * 0.32);
                                    if (piano < 0.28) piano = 0.28;
                                }

                                bool realBreakdownSurge = (fastRms > slowRms3s * 2.15) && (sub + bass > 0.85) && (slowSub3s < 0.24);
                                bool hugeClimaxHit = (db > -8.5) && (sub > 0.65) && (normBassFlux > bassFluxMean * 3.1) && (fastRms > slowRms3s * 1.65);
                                if (kick > 0.60 &&
                                    db > -14.5 &&
                                    loudGate > 0.75 &&
                                    bassDominance > 0.40 &&
                                    (nowMs - lastDropTick) > 6000 &&
                                    (realBreakdownSurge || hugeClimaxHit))
                                {
                                    lastDropTick = nowMs;
                                    drop = Clamp01(0.80 + kick * 0.20);
                                }

                                double bandGate = Clamp01((db + 46.0) / 18.0);
                                for (int b = 0; b < BAND_COUNT; b++)
                                {
                                    int i0 = bandStart[b];
                                    int i1 = bandEnd[b];
                                    double sumBand = 0;
                                    for (int k = i0; k <= i1; k++) sumBand += _prevMag[k];
                                    _bands[b] = Clamp01((sumBand / (i1 - i0 + 1)) * bandGate);
                                }

                                UpdateState(sub, bass, mid, high, energy, kick, snare, piano, drop, db, _bands);
                                if (hasStreamClients)
                                {
                                    Broadcast(FormatJson(sub, bass, mid, high, energy, kick, snare, piano, drop, db, _bands, nowMs));
                                }

                                if (logWriter != null && (kick > 0 || snare > 0 || piano > 0 || drop > 0 || nowMs - lastLogTick > 250))
                                {
                                    lastLogTick = nowMs;
                                    logWriter.WriteLine(string.Format(CultureInfo.InvariantCulture,
                                        "{0},{1:0.0},{2:0.0000},{3:0.00},{4:0.00},{5:0.00},{6:0.00},{7:0.00},{8:0.00},{9:0.00},{10:0.00},{11:0.000}",
                                        nowMs, db, rms, sub, bass, mid, high, kick, snare, piano, drop, agcPeak));
                                }
                            }

                            Thread.Sleep(15);
                        }
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine("[Sago Audio Sync] Reconnecting audio device: " + ex.Message);
                        Thread.Sleep(800);
                    }
                    finally
                    {
                        try { if (audioClient != null) audioClient.Stop(); } catch { }
                        try { if (pCoTaskFormat != IntPtr.Zero) Marshal.FreeCoTaskMem(pCoTaskFormat); } catch { }
                        try { if (pHGlobalFormat != IntPtr.Zero) Marshal.FreeHGlobal(pHGlobalFormat); } catch { }
                        try { if (captureClient != null) Marshal.ReleaseComObject(captureClient); } catch { }
                        try { if (audioClient != null) Marshal.ReleaseComObject(audioClient); } catch { }
                        try { if (device != null) Marshal.ReleaseComObject(device); } catch { }
                        try { if (enumerator != null) Marshal.ReleaseComObject(enumerator); } catch { }
                    }
                }
            }
            finally
            {
                if (logWriter != null) { try { logWriter.Close(); } catch { } }
            }
        }

        private static int ClampInt(int v, int lo, int hi)
        {
            return v < lo ? lo : (v > hi ? hi : v);
        }

        private static double Clamp01(double v)
        {
            return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);
        }

        private static void Fft(double[] re, double[] im)
        {
            int n = re.Length;
            int j = 0;
            for (int i = 0; i < n; i++)
            {
                if (i < j)
                {
                    double tr = re[i]; re[i] = re[j]; re[j] = tr;
                    double ti = im[i]; im[i] = im[j]; im[j] = ti;
                }
                int m = n >> 1;
                while (m >= 1 && j >= m) { j -= m; m >>= 1; }
                j += m;
            }
            for (int len = 2; len <= n; len <<= 1)
            {
                double ang = -2.0 * Math.PI / len;
                double wLenRe = Math.Cos(ang);
                double wLenIm = Math.Sin(ang);
                int half = len >> 1;
                for (int i = 0; i < n; i += len)
                {
                    double wRe = 1.0, wIm = 0.0;
                    for (int k = 0; k < half; k++)
                    {
                        int u = i + k;
                        int v = u + half;
                        double vr = re[v] * wRe - im[v] * wIm;
                        double vi = re[v] * wIm + im[v] * wRe;
                        re[v] = re[u] - vr;
                        im[v] = im[u] - vi;
                        re[u] += vr;
                        im[u] += vi;
                        double nextRe = wRe * wLenRe - wIm * wLenIm;
                        wIm = wRe * wLenIm + wIm * wLenRe;
                        wRe = nextRe;
                    }
                }
            }
        }
    }
}
"@

Add-Type -TypeDefinition $csharpCode -Language CSharp

if ($CheckOnly) {
    $res = [SagoAudioBridge.BridgeServer]::TestWasapiDevice()
    Write-Host "[Sago Audio Sync] Self-check: $res"
    exit 0
}

# Single-instance mutex per port (prevents duplicate background processes!)
$createdNew = $false
$mutexName = "Local\SagoUI_AudioSync_$Port"
$mutex = New-Object System.Threading.Mutex($true, $mutexName, [ref]$createdNew)
if (-not $createdNew) {
    Write-Host "[Sago Audio Sync] Already running in the background (port $Port)." -ForegroundColor DarkYellow
    $mutex.Dispose()
    exit 0
}

$logFile = if ($Log) { Join-Path $PSScriptRoot "sync-debug.log" } else { "" }

Write-Host "==================================================" -ForegroundColor DarkGray
Write-Host "  Sago UI - Live WASAPI Audio Sync Bridge (v3)" -ForegroundColor Gray
Write-Host "  Spotify-Only Isolation + Idle Sleep | Port: $Port" -ForegroundColor DarkCyan
if ($Log) { Write-Host "  Log file: $logFile" -ForegroundColor DarkYellow }
Write-Host "  Press Ctrl+C to stop" -ForegroundColor DarkGray
Write-Host "==================================================" -ForegroundColor DarkGray

$server = New-Object SagoAudioBridge.BridgeServer($Port, $logFile)
try {
    $server.Run()
} finally {
    $server.Stop()
    try { $mutex.ReleaseMutex() } catch {}
    $mutex.Dispose()
}
