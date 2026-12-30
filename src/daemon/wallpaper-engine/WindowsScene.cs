/* Prism Glow · GPL-3.0-only · Modified 2026-12-30. */
// SPDX-License-Identifier: GPL-3.0-only
// Modified 2026-12-27 for Source Wallpapers 1.0.1. Pin just the WE pop-out.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Collections.Concurrent;

public static class PrismScene {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindow(string cls,string caption);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,uint flags);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, [Out] int[] rect);
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent,IntPtr child);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd,StringBuilder name,int length);
    delegate bool ChildCallback(IntPtr hwnd,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr hwnd,ChildCallback callback,IntPtr data);

    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool GdiFlush();
    [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc,int[] info,uint usage,out IntPtr pixels,IntPtr section,uint offset);
    // Use one top-down DIB for both PrintWindow and the system JPEG encoder.
    sealed class Surface: IDisposable {
        public IntPtr DC=CreateCompatibleDC(IntPtr.Zero);
        public Bitmap Image;
        IntPtr bitmap,previous;
        public Surface(){
            IntPtr pixels;
            bitmap=CreateDIBSection(DC,new int[]{40,width,-height,(32<<16)|1,0,0,0,0,0,0},0,out pixels,IntPtr.Zero,0);
            if(bitmap==IntPtr.Zero)throw new InvalidOperationException();
            previous=SelectObject(DC,bitmap);
            Image=new Bitmap(width,height,width*4,PixelFormat.Format32bppRgb,pixels);
        }
        public void Dispose(){
            Image.Dispose();SelectObject(DC,previous);DeleteObject(bitmap);DeleteDC(DC);
        }
    }
    static readonly string exe=Environment.GetEnvironmentVariable("PRISM_WE_EXE");
    static readonly string title="CodexPrismScene"+Guid.NewGuid().ToString("N");
    static int Number(string key,int min,int max,int fallback) {
        int n;
        return Int32.TryParse(Environment.GetEnvironmentVariable(key),out n) && n>=min && n<=max ? n : fallback;
    }
    static readonly int width=Number("PRISM_WE_WIDTH",64,3840,1280);
    static readonly int height=Number("PRISM_WE_HEIGHT",64,2160,720);
    static volatile int rate=Number("PRISM_WE_RATE",1,60,24);
    static volatile bool hardware=Environment.GetEnvironmentVariable("PRISM_WE_HARDWARE")=="1";
    static readonly bool web=Environment.GetEnvironmentVariable("PRISM_WE_WEB")=="1";
    static volatile bool stop;
    static bool Official(int pid) {
        try {
            using(var p=Process.GetProcessById(pid))
                return String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase);
        } catch { return false; }
    }
    static bool Running() {
        foreach(var p in Process.GetProcessesByName("wallpaper64"))
            using(p) if(Official(p.Id))return true;
        return false;
    }
    static bool Valid(IntPtr h) {
        int pid;
        return h!=IntPtr.Zero && FindWindow(null,title)==h &&
            GetWindowThreadProcessId(h,out pid)!=0 && Official(pid);
    }
    // Pin the verified process for the lifetime of this capture. Do not
    // enumerate process modules on every frame or trust a reused PID.
    sealed class SceneOwner : IDisposable {
        readonly Process owner;
        readonly int pid;
        readonly IntPtr window;
        public SceneOwner(IntPtr h) {
            window=h;
            if(GetWindowThreadProcessId(h,out pid)==0)throw new InvalidOperationException();
            owner=Process.GetProcessById(pid);
            try {
                var handle=owner.Handle;
                if(!String.Equals(owner.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase)||!Matches())
                    throw new InvalidOperationException();
            } catch {owner.Dispose();throw;}
        }
        public bool Matches() {
            int current;
            return GetWindowThreadProcessId(window,out current)!=0 && current==pid &&
                FindWindow(null,title)==window && !owner.HasExited;
        }
        public void Dispose(){owner.Dispose();}
    }
    static bool Fits(IntPtr hwnd) {
        var r=new int[4];
        return GetClientRect(hwnd,r) && r[2]==width && r[3]==height;
    }
    // WE adds a DPI-dependent non-client allowance even in borderless mode.
    // Its child Chromium widget may separately be capped to the monitor's
    // work area. Size only our owned pop-out, never the desktop or Codex.
    static bool FitSurface(IntPtr h,SceneOwner owner) {
        if(!owner.Matches())return false;
        if(!Fits(h)){
            if(!SetWindowPos(h,new IntPtr(1),-20000,-20000,width,height,0x10))return false;
            Thread.Sleep(web ? 1 : 140);
        }
        if(!Fits(h)||!owner.Matches())return false;
        if(!web)return true;
        IntPtr widget=IntPtr.Zero;
        string webExe=Path.Combine(Path.GetDirectoryName(exe),"bin","webwallpaper64.exe");
        // Many WebGL projects set canvas.width once on the very first script
        // tick. Resize before page initialization, not after the first frame.
        for(int i=0;i<390&&!stop && widget==IntPtr.Zero;i++){
            if(!owner.Matches())return false;
            EnumChildWindows(h,delegate(IntPtr child,IntPtr ignored) {
                int pid;
                var name=new StringBuilder(128);
                if(GetClassName(child,name,name.Capacity)==0||name.ToString()!="Chrome_WidgetWin_1"||
                   !IsChild(h,child)||GetWindowThreadProcessId(child,out pid)==0)return true;
                try {
                    using(var p=Process.GetProcessById(pid)){
                        if(!String.Equals(p.MainModule.FileName,webExe,StringComparison.OrdinalIgnoreCase))return true;
                        if(!owner.Matches()||!IsChild(h,child)||p.HasExited)return true;
                        // NOMOVE | NOZORDER | NOACTIVATE | NOSENDCHANGING:
                        // retain the requested offscreen render dimensions.
                        if(!Fits(child)&&!SetWindowPos(child,IntPtr.Zero,0,0,width,height,0x416))return true;
                        widget=child;
                        return false;
                    }
                } catch {return true;}
            },IntPtr.Zero);
            if(widget==IntPtr.Zero)Thread.Sleep(5);
        }
        if(stop)return false;
        for(int i=0;i<16&&!stop;i++)Thread.Sleep(100);
        return owner.Matches() && widget!=IntPtr.Zero && IsChild(h,widget) && Fits(widget);
    }
    static void Command(string args,int timeout=8000) {
        var info=new ProcessStartInfo(exe,"-control "+args);
        info.UseShellExecute=false; info.CreateNoWindow=true;
        using(var p=Process.Start(info)) if(!p.WaitForExit(timeout))throw new TimeoutException();
    }
    // Stop can arrive during openWallpaper, PrintWindow or JPEG shutdown.
    // The input thread can close our own verified pop-out independently of
    // those calls. Two short waits fit inside the host's shutdown deadline.
    static readonly object closeGate=new object();
    static volatile bool opening;
    static bool closeRequested;
    static void CloseOwnedWindow(){
        lock(closeGate){
            if(closeRequested)return;
            var h=FindWindow(null,title);
            for(int i=0;i<24 && opening && stop && !Valid(h);i++){
                Thread.Sleep(50);
                h=FindWindow(null,title);
            }
            if(!Valid(h))return;
            closeRequested=true;
            for(int i=0;i<2 && Valid(h);i++){
                try {Command("closeWallpaper -location "+title,1200);}
                catch { /* Recheck the same window before retrying. */ }
                Thread.Sleep(250);
            }
        }
    }
    static void Control(){
        try {
            string line;
            while((line=Console.ReadLine())!=null){
                int n;
                if(line=="jpeg"){hardware=false;continue;}
                if(!int.TryParse(line,out n))break;
                rate=Math.Max(0,Math.Min(60,n));
            }
        } finally { stop=true; CloseOwnedWindow(); }
    }
    public static void Capture(){
        if(!Running())return;
        string project=Environment.GetEnvironmentVariable("PRISM_WE_PROJECT");
        if(!File.Exists(project)||project.Contains("\""))return;
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        var control=new Thread(Control);control.IsBackground=true;control.Start();
        try{
            opening=true;
            if(stop)return;
            Command("openWallpaper -file \""+project+"\" -playInWindow "+title+" -width "+width+" -height "+height+" -borderless true -activate false -x -20000 -y -20000");
            var h=IntPtr.Zero;
            for(int i=0;i<(web?800:100)&&!stop;i++){
                h=FindWindow(null,title);
                if(Valid(h))break;
                Thread.Sleep(web?10:80);
            }
            if(stop||!Valid(h))return;
            opening=false;
            if(!SetWindowPos(h,new IntPtr(1),-20000,-20000,0,0,0x11))return;
            if(!web)for(int i=0;i<18&&!stop;i++)Thread.Sleep(100);
            if(stop || !Valid(h))return;
            using(var fit=new SceneOwner(h))if(!FitSurface(h,fit)||stop)return;
            if(hardware){
                using(var owner=new SceneOwner(h)){
                    // A verified HWND, never a monitor number, path or window pattern.
                    if(!owner.Matches() || h.ToInt64()<=0)return;
                    Console.WriteLine("WE "+h.ToInt64());
                    Console.Out.Flush();
                    while(!stop && hardware && owner.Matches())Thread.Sleep(45);
                    if(stop || !owner.Matches())return;
                }
            }
            var codec=Array.Find(ImageCodecInfo.GetImageEncoders(),c=>c.FormatID==ImageFormat.Jpeg.Guid);
            using(var owner=new SceneOwner(h))
            using(var first=new Surface())
            using(var second=new Surface())
            using(var free=new BlockingCollection<Surface>(2))
            using(var filled=new BlockingCollection<Surface>(2))
            using(var settings=new EncoderParameters(1))
            using(var data=new MemoryStream(256*1024))
            using(var output=new BinaryWriter(Console.OpenStandardOutput())){
                settings.Param[0]=new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,93L);
                free.Add(first);free.Add(second);
                var encoder=new Thread(delegate(){
                    try{
                        foreach(var surface in filled.GetConsumingEnumerable()){
                            try{
                                data.SetLength(0);surface.Image.Save(data,codec,settings);
                                output.Write((int)data.Length);output.Write(data.GetBuffer(),0,(int)data.Length);
                                output.Flush();
                            } finally { free.Add(surface); }
                        }
                    }catch{stop=true;}
                });
                encoder.IsBackground=true;
                encoder.Start();
                try{
                    var clock=Stopwatch.StartNew(); double next=0;
                    while(!stop){
                        int fps=rate;
                        if(fps==0){Thread.Sleep(80);next=clock.Elapsed.TotalMilliseconds;continue;}
                        double delay=next-clock.Elapsed.TotalMilliseconds;
                        if(delay>1)Thread.Sleep((int)delay);
                        Surface surface;
                        if(stop||!owner.Matches())break;
                        if(!free.TryTake(out surface,100))continue;
                        if(!PrintWindow(h,surface.DC,2))break;
                        GdiFlush();filled.Add(surface);
                        next=Math.Max(next+1000.0/fps,clock.Elapsed.TotalMilliseconds);
                    }
                }finally{filled.CompleteAdding();encoder.Join();}
            }
        }finally{CloseOwnedWindow();}
    }
    public static void Thumbnails(){
        string line;
        while((line=Console.ReadLine())!=null){
            try{
                string path=Encoding.UTF8.GetString(Convert.FromBase64String(line));
                using(var img=Image.FromFile(path))
                using(var bmp=new Bitmap(192,108))
                using(var g=Graphics.FromImage(bmp))
                using(var ms=new MemoryStream()){
                    float scale=Math.Max(192f/img.Width,108f/img.Height);
                    float w=img.Width*scale,h=img.Height*scale;
                    g.DrawImage(img,(192-w)/2,(108-h)/2,w,h);
                    bmp.Save(ms,ImageFormat.Jpeg);
                    Console.WriteLine(Convert.ToBase64String(ms.GetBuffer(),0,(int)ms.Length));
                }
            }catch{Console.WriteLine("");}
        }
    }
}
