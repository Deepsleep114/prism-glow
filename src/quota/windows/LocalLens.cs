// WCE · GPL-3.0-only · Windows floating quota window.
// Local, opt-in optics. No file, clipboard, IPC or network output.
// The only source rectangle is the visible widget's own client area.
using System;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace WceQuota {
  // An inverse lens map evaluates three wavelengths independently. The central
  // region has alpha zero, so Windows composites the real desktop there.
  internal sealed class LensMap {
    struct Tap {
      internal int offset,fx,fy;
      internal Tap(double x,double y,int width,int height){
        x=Math.Max(0,Math.Min(width-1.001,x));
        y=Math.Max(0,Math.Min(height-1.001,y));
        int i=(int)x,j=(int)y;
        offset=j*width+i;fx=(int)((x-i)*256);fy=(int)((y-j)*256);
      }
      internal int Read(int[] pixels,int stride,int shift){
        int a=(pixels[offset]>>shift)&255,b=(pixels[offset+1]>>shift)&255;
        int c=(pixels[offset+stride]>>shift)&255,d=(pixels[offset+stride+1]>>shift)&255;
        int top=a*256+(b-a)*fx,bottom=c*256+(d-c)*fx;
        return (top*256+(bottom-top)*fy+32768)>>16;
      }
    }
    struct Optic {
      internal Tap r,g,b;
      internal int at,alpha,red,green,blue;
    }
    readonly Optic[] map;
    internal readonly int width,height;
    internal readonly double scale;
    internal double brightness {get;private set;}
    static int Clip(int c){return Math.Min(255,Math.Max(0,c));}
    internal LensMap(int width,int height,double scale,double radius){
      this.width=width;this.height=height;this.scale=scale;
      double hw=width*.5,hh=height*.5,r=Math.Min(radius*scale,Math.Min(hw,hh));
      double bevel=Math.Min(.61*r,15*scale);
      var all=new Optic[Math.Min(width*height,2*(width+height)*((int)Math.Ceiling(bevel)+1))];
      int n=0;
      for(int j=0;j<height;j++){
        double y=j+.5-hh;
        double v=Math.Max(0,Math.Abs(y)-hh+r)*Math.Sign(y);
        for(int i=0;i<width;i++){
          double x=i+.5-hw;
          if(Math.Abs(x)<hw-r&&Math.Abs(y)<hh-r)continue;
          double u=Math.Max(0,Math.Abs(x)-hw+r)*Math.Sign(x);
          double length=Math.Sqrt(u*u+v*v),edge=r-length;
          if(edge<0||edge>=bevel||length<.1)continue;
          double nx=u/length,ny=v/length;
          double t=1-edge/bevel;
          double slope=t*t*(2.6-1.6*t);
          double bend=bevel*1.19*slope;
          double dispersion=scale*(.28+2.18*t*t)*slope;
          double fade=Math.Min(1,edge/scale)*Math.Min(1,t*4.0);
          // A subdued iridescent glint is still visible on a flat background.
          // Most colour comes from the separately refracted source samples.
          double angle=Math.Atan2(ny,nx)*3.4+x/(64*scale)+y/(51*scale);
          double flare=31*Math.Exp(-Math.Pow((edge/scale-2.65)/1.85,2));
          var p=new Optic();
          p.at=j*width+i;
          p.alpha=(int)(fade*247);
          p.r=new Tap(i-nx*(bend-dispersion),j-ny*(bend-dispersion),width,height);
          p.g=new Tap(i-nx*bend,j-ny*bend,width,height);
          p.b=new Tap(i-nx*(bend+dispersion),j-ny*(bend+dispersion),width,height);
          p.red=(int)(flare*(.48+Math.Cos(angle)));
          p.green=(int)(flare*(.45+Math.Cos(angle+2.0944)));
          p.blue=(int)(flare*(.62+Math.Cos(angle+4.1888)));
          all[n++]=p;
        }
      }
      Array.Resize(ref all,n);map=all;
    }
    internal bool Shade(int[] source,int[] dst){
      long y=0,n=0;
      for(int j=height/6;j<height-height/6;j+=9)for(int i=width/9;i<width-width/9;i+=11){
        int c=source[j*width+i];
        y+=54*((c>>16)&255)+183*((c>>8)&255)+19*(c&255);n++;
      }
      brightness=y/(256.0*Math.Max(1,n));
      bool changed=false;
      for(int i=0;i<map.Length;i++){
        var p=map[i];int a=p.alpha;
        int r=Clip(p.r.Read(source,width,16)+p.red);
        int g=Clip(p.g.Read(source,width,8)+p.green);
        int b=Clip(p.b.Read(source,width,0)+p.blue);
        int pixel=(a<<24)|(((r*a+127)/255)<<16)|(((g*a+127)/255)<<8)|((b*a+127)/255);
        if(dst[p.at]!=pixel){dst[p.at]=pixel;changed=true;}
      }
      return changed;
    }
  }

  // Native pixel buffer is always client-sized, never monitor-sized. A frame
  // in flight is discarded after moving, hiding, closing or switching modes.
  internal sealed class LocalLens : IDisposable {
    [StructLayout(LayoutKind.Sequential)] struct Box {public int left,top,right,bottom;}
    [StructLayout(LayoutKind.Sequential)] struct Dib {
      public uint size;public int width,height;public ushort planes,bits;
      public uint compression,bytes;public int x,y;public uint used,important;
    }
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr hwnd,uint affinity);
    [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr hwnd,out uint affinity);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Box rect);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd,IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc,ref Dib info,uint usage,out IntPtr bits,IntPtr section,uint offset);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool GdiFlush();
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr dst,int x,int y,int w,int h,IntPtr src,int left,int top,uint op);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attr,out int val,int size);
    const uint ExcludeSelf=0x11;
    sealed class Buffer : IDisposable {
      internal readonly LensMap map;
      internal readonly int[] source,pixels;
      readonly IntPtr dc,dib,bits,prior;
      internal Buffer(int w,int h,double scale,double radius){
        source=new int[w*h];pixels=new int[w*h];map=new LensMap(w,h,scale,radius);
        try{
          dc=CreateCompatibleDC(IntPtr.Zero);
          var info=new Dib{size=40,width=w,height=-h,planes=1,bits=32};
          dib=CreateDIBSection(dc,ref info,0,out bits,IntPtr.Zero,0);
          if(dc==IntPtr.Zero||dib==IntPtr.Zero||bits==IntPtr.Zero)throw new InvalidOperationException();
          prior=SelectObject(dc,dib);
          if(prior==IntPtr.Zero||prior==new IntPtr(-1))throw new InvalidOperationException();
        }catch{Dispose();throw;}
      }
      internal bool Render(IntPtr hwnd,Box box,Func<bool> canceled){
        bool copied=false;
        if(canceled()||!Valid(hwnd,box))return false;
        var desktop=GetDC(IntPtr.Zero);
        if(desktop==IntPtr.Zero)throw new InvalidOperationException();
        try{
          // Do not read any padding beyond the rectangle or any other monitor.
          copied=BitBlt(dc,0,0,map.width,map.height,desktop,box.left,box.top,0x00CC0020);
          GdiFlush();
        }finally{ReleaseDC(IntPtr.Zero,desktop);}
        if(!copied)throw new InvalidOperationException();
        if(canceled())return false;
        try{
          Marshal.Copy(bits,source,0,source.Length);
          return map.Shade(source,pixels);
        }finally{
          Array.Clear(source,0,source.Length);
          Marshal.Copy(source,0,bits,source.Length);
        }
      }
      public void Dispose(){
        Array.Clear(pixels,0,pixels.Length);Array.Clear(source,0,source.Length);
        if(dc!=IntPtr.Zero&&prior!=IntPtr.Zero)SelectObject(dc,prior);
        if(dib!=IntPtr.Zero)DeleteObject(dib);
        if(dc!=IntPtr.Zero)DeleteDC(dc);
      }
    }
    readonly GlassWindow owner;
    readonly IntPtr hwnd;
    readonly DispatcherTimer timer=new DispatcherTimer(DispatcherPriority.Background);
    readonly Action<bool> changed;
    readonly Action failed;
    Buffer data;
    WriteableBitmap image;
    int quiet;
    bool busy;
    volatile bool closed;
    bool enabled;
    internal ImageSource Image {get{return image;}}
    internal bool Active {get{return enabled&&!closed;}}
    static bool Valid(IntPtr handle,Box b){
      uint affinity;Box z;int cloaked;
      return IsWindowVisible(handle)&&!IsIconic(handle)&&GetWindowRect(handle,out z)&&
        z.left==b.left&&z.top==b.top&&z.right==b.right&&z.bottom==b.bottom&&
        GetWindowDisplayAffinity(handle,out affinity)&&affinity==ExcludeSelf&&
        DwmGetWindowAttribute(handle,14,out cloaked,4)==0&&cloaked==0;
    }
    internal LocalLens(GlassWindow window,Action<bool> refresh,Action error){
      owner=window;changed=refresh;failed=error;
      hwnd=new WindowInteropHelper(owner).Handle;
      uint affinity;
      // Respect capture restrictions and never sample our own copy recursively.
      enabled=hwnd!=IntPtr.Zero&&SetWindowDisplayAffinity(hwnd,ExcludeSelf)&&
        GetWindowDisplayAffinity(hwnd,out affinity)&&affinity==ExcludeSelf;
      if(!enabled){SetWindowDisplayAffinity(hwnd,0);return;}
      timer.Tick+=Tick;
      timer.Interval=TimeSpan.FromMilliseconds(38);
      timer.Start();
    }
    internal void Wake(){
      if(closed)return;
      quiet=0;timer.Interval=TimeSpan.FromMilliseconds(32);
    }
    internal void Resize(){
      image=null;Wake();
    }
    async void Tick(object sender,EventArgs e){
      if(closed||busy||!owner.IsVisible||owner.Opacity<.01)return;
      Box b;
      if(!GetWindowRect(hwnd,out b)||!Valid(hwnd,b))return;
      int w=b.right-b.left,h=b.bottom-b.top;
      double scale=VisualTreeHelper.GetDpi(owner).DpiScaleX;
      // A malformed or transitional RECT must never expand the capture area.
      if(w<32||h<24||w>1536||h>1600||Math.Abs(w-owner.Width*scale)>2||Math.Abs(h-owner.Height*scale)>2)return;
      busy=true;
      try{
        if(data==null||data.map.width!=w||data.map.height!=h||data.map.scale!=scale){
          if(data!=null)data.Dispose();
          data=null;image=null;
          data=new Buffer(w,h,scale,owner.Expanded?28:26);
        }
        bool fresh=await Task.Run(()=>data.Render(hwnd,b,()=>closed));
        if(closed||!owner.IsVisible||!Valid(hwnd,b))return;
        bool repaint=fresh||image==null;
        if(repaint){
          if(image==null)image=new WriteableBitmap(w,h,96*scale,96*scale,PixelFormats.Pbgra32,null);
          image.WritePixels(new Int32Rect(0,0,w,h),data.pixels,w*4,0);
          quiet=0;
        }else quiet=Math.Min(60,quiet+1);
        if(data.map.brightness>165&&!owner.Day||data.map.brightness<116&&owner.Day)
          changed(data.map.brightness>165);
        else if(repaint)changed(owner.Day);
        timer.Interval=TimeSpan.FromMilliseconds(quiet>=25?350:quiet>=8?135:owner.IsMouseOver?38:74);
      }catch{
        if(!closed){Dispose();failed();}
      }finally{
        busy=false;if(closed)Release();
      }
    }
    void Release(){
      if(data!=null){data.Dispose();data=null;}
      image=null;
    }
    public void Dispose(){
      if(closed)return;
      closed=true;timer.Stop();timer.Tick-=Tick;
      if(enabled){enabled=false;SetWindowDisplayAffinity(hwnd,0);}
      if(!busy)Release();
    }
  }
}
