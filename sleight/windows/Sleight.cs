// The Windows half of sleight. Serves the page to this computer only, and turns
// a short list of commands into mouse and keyboard input. Written for the C#
// compiler that comes with Windows, so there is nothing to install.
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

public static class Sleight {
  // ---- Windows input ----
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy, data; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mouse; [FieldOffset(0)] public KEYBDINPUT key; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

  const uint MOVE = 1, LDOWN = 2, LUP = 4, WHEEL = 0x800, ABSOLUTE = 0x8000, KEYUP = 2, EXTENDED = 1;
  static readonly object gate = new object();
  static readonly Stopwatch clock = Stopwatch.StartNew();
  static bool held;
  static bool placed;
  static POINT last;
  static long heard, yieldedUntil;

  static void Mouse(uint flags, int dx, int dy, int data) {
    INPUT i = new INPUT(); i.type = 0;
    i.u.mouse.dx = dx; i.u.mouse.dy = dy; i.u.mouse.data = data; i.u.mouse.flags = flags;
    SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT)));
  }
  static bool IsExtended(ushort vk) { return (vk >= 0x21 && vk <= 0x28) || vk == 0x5B || (vk >= 0xAD && vk <= 0xB3); }
  /// Press keys in order, then let go in reverse, in one call so nothing lands between them.
  static void Keys(params ushort[] vks) {
    INPUT[] all = new INPUT[vks.Length * 2];
    for (int n = 0; n < all.Length; n++) {
      ushort vk = n < vks.Length ? vks[n] : vks[all.Length - 1 - n];
      all[n].type = 1; all[n].u.key.vk = vk;
      all[n].u.key.flags = (n < vks.Length ? 0 : KEYUP) | (IsExtended(vk) ? EXTENDED : 0);
    }
    SendInput((uint)all.Length, all, Marshal.SizeOf(typeof(INPUT)));
  }
  static void Release() { if (held) { Mouse(LUP, 0, 0, 0); held = false; } }

  // The whole list of keys a hand can press. Nothing else can be sent.
  static readonly Dictionary<string, ushort[]> keys = new Dictionary<string, ushort[]> {
    { "play", new ushort[] { 0xB3 } }, { "next-track", new ushort[] { 0xB0 } }, { "last-track", new ushort[] { 0xB1 } },
    { "left", new ushort[] { 0x25 } }, { "right", new ushort[] { 0x27 } }, { "black", new ushort[] { 0x42 } },
    { "next-desktop", new ushort[] { 0x11, 0x5B, 0x27 } }, { "last-desktop", new ushort[] { 0x11, 0x5B, 0x25 } }
  };

  /// True while the person is using the real mouse. Their hand on the mouse always wins.
  static bool Yielding() {
    POINT p; GetCursorPos(out p);
    if (placed && (Math.Abs(p.x - last.x) > 6 || Math.Abs(p.y - last.y) > 6)) { yieldedUntil = clock.ElapsedMilliseconds + 1200; last = p; Release(); }
    return clock.ElapsedMilliseconds < yieldedUntil;
  }

  static int Whole(string s, int limit) {
    int n;
    if (!int.TryParse(s, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out n) || Math.Abs((long)n) > limit) throw new FormatException();
    return n;
  }
  static double Share(string s) {
    double v;
    if (!double.TryParse(s, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out v) || !(v >= 0 && v <= 1)) throw new FormatException();
    return v;
  }

  /// Run one command line. Throws FormatException for anything not on the list.
  static void Do(string line) {
    string[] a = line.Split(' ');
    string what = a[0];
    int parts = what == "move" ? 3 : (what == "down" || what == "up") ? 1 : 2;
    if (a.Length != parts) throw new FormatException();
    if (what == "up") { Release(); return; }
    if (what == "move") {
      double x = Share(a[1]), y = Share(a[2]);
      if (Yielding()) return;
      int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
      int px = (int)Math.Round(x * (w - 1)), py = (int)Math.Round(y * (h - 1));
      Mouse(MOVE | ABSOLUTE, (int)((px * 65536L + 32768) / w), (int)((py * 65536L + 32768) / h), 0);
      GetCursorPos(out last); placed = true;
      return;
    }
    if (what == "down") { if (!Yielding() && !held) { Mouse(LDOWN, 0, 0, 0); held = true; } return; }
    if (what == "scroll") { int n = Whole(a[1], 800); if (!Yielding()) Mouse(WHEEL, 0, 0, n); return; }
    if (what == "zoom") {
      int n = Whole(a[1], 5);
      INPUT c = new INPUT(); c.type = 1; c.u.key.vk = 0x11;
      SendInput(1, new INPUT[] { c }, Marshal.SizeOf(typeof(INPUT)));
      try { for (int i = 0; i < Math.Abs(n); i++) Mouse(WHEEL, 0, 0, n > 0 ? 120 : -120); }
      finally { c.u.key.flags = KEYUP; SendInput(1, new INPUT[] { c }, Marshal.SizeOf(typeof(INPUT))); }
      return;
    }
    if (what == "volume") { int n = Whole(a[1], 10); for (int i = 0; i < Math.Abs(n); i++) Keys(n > 0 ? (ushort)0xAF : (ushort)0xAE); return; }
    if (what == "key") { ushort[] k; if (!keys.TryGetValue(a[1], out k)) throw new FormatException(); Keys(k); return; }
    throw new FormatException();
  }

  // ---- The page, served to this computer only ----
  static string root, token, host;
  static readonly Dictionary<string, string> types = new Dictionary<string, string> {
    { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" },
    { ".wasm", "application/wasm" }, { ".task", "application/octet-stream" }
  };

  static string ReadLine(Stream s, ref int budget) {
    StringBuilder b = new StringBuilder();
    while (true) {
      int c = s.ReadByte();
      if (c < 0) return null;
      if (--budget < 0) throw new InvalidDataException();
      if (c == '\n') return b.ToString().TrimEnd('\r');
      b.Append((char)c);
    }
  }
  static void Reply(Stream s, string status, string type, byte[] body, bool head) {
    byte[] top = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.Length +
      "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer" +
      // The tracking library would like to report usage to its maker. This stops it: the page may talk to this computer only.
      "\r\nContent-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" +
      "\r\nPermissions-Policy: camera=(self), microphone=(), geolocation=()\r\n\r\n");
    s.Write(top, 0, top.Length);
    if (!head) s.Write(body, 0, body.Length);
    s.Flush();
  }
  static void Say(Stream s, string status, string text) { Reply(s, status, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes(text), false); }
  static bool Same(string a, string b) {
    if (a == null || a.Length != b.Length) return false;
    int x = 0; for (int i = 0; i < a.Length; i++) x |= a[i] ^ b[i];
    return x == 0;
  }

  static void Talk(TcpClient client) {
    try {
      client.NoDelay = true; client.ReceiveTimeout = 30000; client.SendTimeout = 10000;
      using (client) using (Stream w = client.GetStream()) using (Stream s = new BufferedStream(w, 16384)) {
        while (true) {
          int budget = 16384;
          string first = ReadLine(s, ref budget);
          if (string.IsNullOrEmpty(first)) return;
          string[] r = first.Split(' ');
          Dictionary<string, string> h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
          string line;
          while (!string.IsNullOrEmpty(line = ReadLine(s, ref budget))) { int c = line.IndexOf(':'); if (c > 0) h[line.Substring(0, c)] = line.Substring(c + 1).Trim(); }
          if (line == null || r.Length != 3) return;
          string v;
          // A web page elsewhere could aim requests at this port. Only our own address, page and token get through.
          if (!h.TryGetValue("Host", out v) || v != host) { Say(w, "403 Forbidden", "Wrong address"); return; }
          if (h.TryGetValue("Origin", out v) && v != "http://" + host) { Say(w, "403 Forbidden", "Wrong page"); return; }
          if (r[0] == "POST" && r[1] == "/do") {
            h.TryGetValue("X-Sleight", out v);
            if (!Same(v, token)) { Say(w, "403 Forbidden", "Wrong token"); return; }
            int n;
            if (!h.TryGetValue("Content-Length", out v) || !int.TryParse(v, NumberStyles.None, CultureInfo.InvariantCulture, out n) || n > 4096) { Say(w, "413 Payload Too Large", "Too long"); return; }
            byte[] body = new byte[n];
            for (int got = 0; got < n;) { int k = s.Read(body, got, n - got); if (k <= 0) return; got += k; }
            string answer = "ok";
            try {
              lock (gate) {
                heard = clock.ElapsedMilliseconds;
                foreach (string c in Encoding.ASCII.GetString(body).Split('\n')) if (c.Length > 0) Do(c);
                if (clock.ElapsedMilliseconds < yieldedUntil) answer = "mouse";
              }
            } catch (FormatException) { Say(w, "400 Bad Request", "Unknown command"); continue; }
            Say(w, "200 OK", answer);
          } else if (r[0] == "GET" || r[0] == "HEAD") {
            string path = r[1].Split('?')[0];
            string file = Path.GetFullPath(Path.Combine(root, path == "/" ? "index.html" : Uri.UnescapeDataString(path).TrimStart('/').Replace('/', Path.DirectorySeparatorChar)));
            string type;
            if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !types.TryGetValue(Path.GetExtension(file).ToLowerInvariant(), out type) || !File.Exists(file)) { Say(w, "404 Not Found", "Not found"); continue; }
            Reply(w, "200 OK", type, File.ReadAllBytes(file), r[0] == "HEAD");
          } else { Say(w, "405 Method Not Allowed", "Not allowed"); return; }
        }
      }
    } catch (Exception) { /* the browser went away or sent nonsense: drop this connection only */ }
  }

  static string FindBrowser() {
    string[] roots = { Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetEnvironmentVariable("ProgramFiles"), Environment.GetEnvironmentVariable("LocalAppData") };
    foreach (string app in new string[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" })
      foreach (string r in roots) if (!string.IsNullOrEmpty(r) && File.Exists(Path.Combine(r, app))) return Path.Combine(r, app);
    return null;
  }

  /// Start. With `quiet`, print the address and run until the process is stopped; the tests use that.
  public static int Run(string webRoot, bool quiet) {
    SetProcessDPIAware();
    root = Path.GetFullPath(webRoot).TrimEnd(Path.DirectorySeparatorChar);
    byte[] random = new byte[24];
    using (RandomNumberGenerator g = RandomNumberGenerator.Create()) g.GetBytes(random);
    token = BitConverter.ToString(random).Replace("-", "").ToLowerInvariant();
    // The same port each time, so the browser remembers the camera permission.
    TcpListener listener = new TcpListener(IPAddress.Loopback, quiet ? 0 : 47811);
    try { listener.Start(); } catch (SocketException) { listener = new TcpListener(IPAddress.Loopback, 0); listener.Start(); }
    host = "127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port;
    string address = "http://" + host + "/#" + token;

    Thread serve = new Thread(delegate() { while (true) { TcpClient c = listener.AcceptTcpClient(); Thread t = new Thread(delegate() { Talk(c); }); t.IsBackground = true; t.Start(); } });
    serve.IsBackground = true; serve.Start();
    // If the page stops talking while the button is down, let go.
    Thread guard = new Thread(delegate() { while (true) { Thread.Sleep(100); lock (gate) if (held && clock.ElapsedMilliseconds - heard > 600) Release(); } });
    guard.IsBackground = true; guard.Start();
    AppDomain.CurrentDomain.ProcessExit += delegate { Release(); };

    if (quiet) { Console.WriteLine(address); Console.Out.Flush(); Thread.Sleep(Timeout.Infinite); return 0; }
    string browser = FindBrowser();
    if (browser == null) { Console.WriteLine("sleight needs Microsoft Edge or Google Chrome, and found neither."); return 1; }
    string profile = Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "sleight"), "browser");
    Directory.CreateDirectory(profile);
    // The flags keep the camera running while other windows cover this one.
    string flags = "--app=" + address + " --user-data-dir=\"" + profile + "\" --window-size=1120,800 --no-first-run --no-default-browser-check" +
      " --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion";
    ProcessStartInfo start = new ProcessStartInfo(browser, flags); start.UseShellExecute = false;
    Console.WriteLine("sleight is running. Close its window to stop.");
    using (Process p = Process.Start(start)) p.WaitForExit();
    lock (gate) Release();
    return 0;
  }
}
