// WCE · GPL-3.0-only · Standalone Windows quota glass, 2026-12-30.
// The native companion draws the numeric view received over its private pipe.
// No browser engine or global hooks. Optional optical sampling stays in LocalLens.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Threading;
using Forms=System.Windows.Forms;

namespace WceQuota {
  internal sealed class QuotaPeriod {
    public int? mins {get; set;}
    public int? left {get; set;}
    public long? reset {get; set;}
    public long at {get; set;}
    public double? pace {get; set;}
    public long? eta {get; set;}
    public long[][] points {get; set;}
  }
  internal sealed class ProfileView {
    public UsageChart usage {get; set;}
    public string usageIssue {get; set;}
    public long at {get; set;}
    public long? next {get; set;}
    public bool busy {get; set;}
    public string error {get; set;}
    public bool blocked {get; set;}
    public string group {get; set;}
    public int index {get; set;}
    public int total {get; set;}
    public QuotaPeriod[] windows {get; set;}
  }
  internal sealed class GlassFrame {
    public bool local {get;set;}
    public long now {get; set;}
    public int slot {get; set;}
    public int hours {get; set;}
    public string warning {get; set;}
    public ProfileView[] profiles {get; set;}
  }

  internal sealed partial class GlassWindow : System.Windows.Window {
    [StructLayout(LayoutKind.Sequential)] struct AccentPolicy { public int state,flags,color,animation; }
    [StructLayout(LayoutKind.Sequential)] struct Attribute { public int kind; public IntPtr data; public int size; }
    [DllImport("user32.dll")] static extern int SetWindowCompositionAttribute(IntPtr h,ref Attribute data);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int left,int top,int right,int bottom,int w,int h);
    [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr h,IntPtr region,bool redraw);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
    [DllImport("dwmapi.dll")] static extern int DwmIsCompositionEnabled(out bool enabled);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr handle);

    readonly Action<string> send;
    readonly Action quit;
    readonly DispatcherTimer clock=new DispatcherTimer(), dwell=new DispatcherTimer(), leave=new DispatcherTimer();
    readonly JavaScriptSerializer parser=new JavaScriptSerializer();
    readonly Surface face;
    readonly Layer plate;
    readonly ClearRim rim=new ClearRim();
    int finish=0;
    LocalLens lens;
    MonitorBackdrop backdrop;
    bool materialFailed;
    internal bool HasBackdrop {get{return backdrop!=null&&backdrop.Attached;}}
    internal double BackdropStrength {get{return finish==4?1.0:open?.82:.64;}}
    bool autoInk=true,starting;
    readonly Action fallback;
    internal bool HasRefraction {get{return lens!=null&&lens.Active&&lens.Image!=null;}}
    double glint=-1;
    readonly int[] selectedGroup=new int[2];
    readonly bool dual,anchored;
    IntPtr opener;
    readonly DispatcherTimer focusCheck=new DispatcherTimer();
    readonly Dictionary<string,Button> buttons=new Dictionary<string,Button>();
    GlassFrame frame;
    int slot=0,hours=3;
    bool open,locked,dragging,pressed,light,blurred,retiring;
    Point down,anchor;
    double restoreX,restoreY,inspect=-1;
    long time,lastPaint;
    string hover="";
    const int FullWidth=372,FullHeight=388,SmallHeight=52;
    internal bool Expanded {get{return open;}}
    internal bool Frost {get{return blurred;}}
    internal bool Day {get{return light;}}
    internal int Account {get{return slot;}}
    int SmallWidth {get{return dual||Periods(Current).Length>1?278:184;}}
    static readonly DateTime Epoch=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
    static long Now {get{return (long)(DateTime.UtcNow-Epoch).TotalMilliseconds;}}
    static DateTime Local(long stamp){return Epoch.AddMilliseconds(stamp).ToLocalTime();}
    static string DateLabel(long stamp){return Local(stamp).ToString("M/d HH:mm");}
    static string Percent(int? n){return n.HasValue?n.Value.ToString()+"%":"—";}
    static string Label(int? m){
      if(m==10080)return "周";if(m==300)return "5 小时";
      if(!m.HasValue)return "未知周期";
      return m%1440==0?(m/1440)+" 天":m%60==0?(m/60)+" 小时":m+" 分钟";
    }
    static string Countdown(long ms){
      int minutes=(int)Math.Ceiling(Math.Max(0,ms)/60000.0);
      if(minutes>=1440)return minutes/1440+" 天 "+(minutes%1440/60)+" 小时 "+(minutes%60)+" 分";
      if(minutes>=60)return minutes/60+" 小时 "+(minutes%60)+" 分";
      return ms<60000?(int)Math.Ceiling(Math.Max(0,ms)/1000.0)+" 秒":minutes+" 分钟";
    }
    ProfileView Profile(int i){return frame!=null&&i<frame.profiles.Length?frame.profiles[i]:null;}
    ProfileView Current {get{return Profile(slot);}}
    static QuotaPeriod[] Periods(ProfileView p){return p==null||p.windows==null?new QuotaPeriod[0]:p.windows;}
    static QuotaPeriod First(ProfileView p){return Periods(p).FirstOrDefault(w=>w.mins==10080)??Periods(p).FirstOrDefault();}
    int? LeftOf(QuotaPeriod w){
      if(w==null||w.at>time+5000||time-w.at>=300000||w.reset<=time)return null;
      return w.left;
    }
    internal GlassWindow(bool both,Action<string> request,Action stop,bool refract=false,Action unavailable=null,bool fromButton=false,bool useLocal=false) {
      localTokens=useLocal;localAllowed=useLocal;
      send=request;quit=stop;dual=both;fallback=unavailable;anchored=fromButton;
      finish=refract?3:4;
      Title="额度岛 · 桌面玻璃";WindowStyle=WindowStyle.None;
      AllowsTransparency=true;Background=Brushes.Transparent;
      Topmost=true;ShowInTaskbar=false;ShowActivated=false;ResizeMode=ResizeMode.NoResize;
      WindowStartupLocation=WindowStartupLocation.Manual;
      Width=SmallWidth;Height=SmallHeight;
      UseLayoutRounding=true;SnapsToDevicePixels=false;
      TextOptions.SetTextFormattingMode(this,TextFormattingMode.Ideal);
      TextOptions.SetTextRenderingMode(this,TextRenderingMode.Grayscale);
      plate=new Layer(this);face=new Surface(this){Background=Brushes.Transparent};
      var layers=new Grid();layers.Children.Add(plate);layers.Children.Add(face);
      Content=layers;
      SetInkShadow();
      time=Now;
      var desk=SystemParameters.WorkArea;
      Left=desk.Right-Width-36;Top=desk.Top+62;
      restoreX=Left;restoreY=Top;
      SourceInitialized+=(s,e)=>{
        var src=HwndSource.FromHwnd(new WindowInteropHelper(this).Handle);
        if(src!=null)src.AddHook(OnMessage);
        ApplyGlass();Constrain();
      };
      SizeChanged+=(s,e)=>{SetShape();if(lens!=null)lens.Resize();if(backdrop!=null)backdrop.Update();plate.InvalidateVisual();face.InvalidateVisual();};
      LocationChanged+=(s,e)=>{if(lens!=null)lens.Wake();if(backdrop!=null)backdrop.Update();};
      Activated+=(s,e)=>{if(backdrop!=null)backdrop.Update();};
      IsVisibleChanged+=(s,e)=>{
        if(IsVisible){clock.Start();if(anchored)focusCheck.Start();SyncBackdrop();SyncLens();Repaint();send("show");View();}
        else{StopLens();StopBackdrop();clock.Stop();focusCheck.Stop();leave.Stop();dwell.Stop();send("hide");}
      };
      focusCheck.Interval=TimeSpan.FromMilliseconds(160);
      focusCheck.Tick+=(s,e)=>{
        if(!IsVisible||retiring||ContextMenu.IsOpen||pressed||choosingSource)return;
        var current=GetForegroundWindow();
        if(current!=IntPtr.Zero&&current!=opener&&current!=new WindowInteropHelper(this).Handle)SetShown(false);
      };
      clock.Interval=TimeSpan.FromSeconds(1);
      clock.Tick+=(s,e)=>{
        long n=Now;
        bool boundary=n/60000!=lastPaint/60000||n<lastPaint||n-lastPaint>15000;
        foreach(var p in frame==null?new ProfileView[0]:frame.profiles){
          foreach(var w in Periods(p)){
            if((w.reset>lastPaint&&w.reset<=n+60000)||(w.at+300000>lastPaint&&w.at+300000<=n))boundary=true;
          }
          if(p.next>lastPaint&&p.next<=n)boundary=true;
        }
        if(boundary)Repaint();
      };
      dwell.Interval=TimeSpan.FromMilliseconds(370);
      dwell.Tick+=(s,e)=>{dwell.Stop();if(!open&&!pressed&&IsMouseOver)Expand(true,false);};
      leave.Interval=TimeSpan.FromMilliseconds(400);
      leave.Tick+=(s,e)=>{leave.Stop();if(open&&!locked&&!pressed&&!IsMouseOver)Expand(false,false);};
      MouseEnter+=(s,e)=>{leave.Stop();if(lens!=null)lens.Wake();if(!open&&!pressed)dwell.Start();};
      MouseLeave+=(s,e)=>{dwell.Stop();inspect=glint=-1;hover="";plate.InvalidateVisual();face.InvalidateVisual();if(open&&!locked)leave.Start();};
      MouseLeftButtonDown+=Down;MouseMove+=Move;MouseLeftButtonUp+=Up;
      LostMouseCapture+=(s,e)=>{if(!IsMouseCaptured){pressed=false;dragging=false;}};
      PreviewKeyDown+=Keys;
      Closing+=(s,e)=>{if(!retiring){e.Cancel=true;SetShown(false);}};
      Closed+=(s,e)=>{StopLens();StopBackdrop();focusCheck.Stop();clock.Stop();dwell.Stop();leave.Stop();};
      InitMenu();ControlsForState();
    }
    IntPtr OnMessage(IntPtr h,int msg,IntPtr w,IntPtr l,ref bool handled){
      if(msg==0x007E||msg==0x02E0||msg==0x031E||msg==0x001A)
        Dispatcher.BeginInvoke(new Action(()=>{if(!retiring){Constrain();ApplyGlass();SyncBackdrop();SyncLens();Repaint();}}));
      return IntPtr.Zero;
    }
    void SetShape(){
      var hwnd=new WindowInteropHelper(this).Handle;
      if(hwnd==IntPtr.Zero)return;
      if(finish!=2){SetWindowRgn(hwnd,IntPtr.Zero,true);return;}
      var scale=Scale();double diameter=open?56:SmallHeight;
      var rgn=CreateRoundRectRgn(0,0,(int)Math.Round(Width*scale)+1,(int)Math.Round(Height*scale)+1,
        (int)Math.Round(diameter*scale),(int)Math.Round(diameter*scale));
      if(rgn!=IntPtr.Zero&&SetWindowRgn(hwnd,rgn,true)==0)DeleteObject(rgn);
    }
    void ApplyGlass(){
      SetShape();blurred=false;
      var hwnd=new WindowInteropHelper(this).Handle;
      if(hwnd==IntPtr.Zero)return;
      IntPtr ptr=IntPtr.Zero;
      try{
        bool ok;
        var setting=Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","EnableTransparency",1);
        bool canBlur=!SystemParameters.HighContrast&&GetSystemMetrics(0x1000)==0&&Convert.ToInt32(setting)!=0&&DwmIsCompositionEnabled(out ok)==0&&ok;
        canBlur=canBlur&&finish==2;
        var accent=new AccentPolicy{state=canBlur?3:0,flags=0,color=0,animation=0};
        int size=Marshal.SizeOf(accent);ptr=Marshal.AllocHGlobal(size);
        Marshal.StructureToPtr(accent,ptr,false);
        var attr=new Attribute{kind=19,data=ptr,size=size};
        blurred=SetWindowCompositionAttribute(hwnd,ref attr)!=0&&canBlur;
      }catch{}finally{if(ptr!=IntPtr.Zero)Marshal.FreeHGlobal(ptr);}
    }
    double Scale(){
      var ps=PresentationSource.FromVisual(this);
      if(ps!=null&&ps.CompositionTarget!=null)return ps.CompositionTarget.TransformToDevice.M11;
      // Before the first Show(), WPF has a HWND but no presentation source.
      // Convert the trigger's physical coordinates exactly once, including at 150%.
      var h=new WindowInteropHelper(this).Handle;
      if(h!=IntPtr.Zero){
        var dpi=GetDpiForWindow(h);
        if(dpi>0)return dpi/96.0;
      }
      return VisualTreeHelper.GetDpi(this).DpiScaleX;
    }
    void Constrain(){
      double k=Scale();
      var center=new System.Drawing.Point((int)((Left+Width/2)*k),(int)((Top+Height/2)*k));
      var area=Forms.Screen.FromPoint(center).WorkingArea;
      Left=Math.Max(area.Left/k,Math.Min(Left,area.Right/k-Width));
      Top=Math.Max(area.Top/k,Math.Min(Top,area.Bottom/k-Height));
    }
    internal void Home(){
      if(anchored){SetShown(false);return;}
      Expand(false,false);
      var desk=SystemParameters.WorkArea;
      Left=desk.Right-Width-36;Top=desk.Top+62;Constrain();
      if(!IsVisible)SetShown(true);
    }
    internal void SetShown(bool show){
      if(show){Show();Constrain();}
      else if(anchored){if(IsVisible)Hide();}
      else{Expand(false,false);Hide();}
    }
    internal void PopupAt(int x,int y){
      if(!anchored||retiring)return;
      if(!IsVisible){
        opener=GetForegroundWindow();open=locked=true;inspect=-1;
        Width=FullWidth;Height=FullHeight;ControlsForState();
        new WindowInteropHelper(this).EnsureHandle();
      }
      double k=Scale();
      Left=x/k-Width;Top=y/k;
      Constrain();
      if(!IsVisible)Show();
      SetShape();Repaint();
    }
    internal void Shutdown(){
      retiring=true;StopLens();StopBackdrop();frame=null;Close();
    }
    void View(){
      send("view "+slot+" "+hours+" "+(open?"1":"0")+" "+selectedGroup[slot]);
      MetricRequest();
    }
    internal void Accept(string json){
      var f=parser.Deserialize<GlassFrame>(json);
      if(f==null||f.profiles==null||f.profiles.Length<1||f.profiles.Length>2)return;
      frame=f;
      if(slot>=frame.profiles.Length)slot=0;
      if(f.slot==slot)selectedGroup[slot]=Current.index;
      if(tokens&&f.local==localTokens&&f.slot==slot&&Current.usage!=null&&Current.usage.weekly==weekly)
        weekOffset[slot]=Current.usage.offset;
      if(!open&&Width!=SmallWidth){Width=SmallWidth;Constrain();}
      Repaint();
    }
    void Repaint(){
      time=Now;lastPaint=time;
      plate.InvalidateVisual();face.InvalidateVisual();
    }
    void Expand(bool next,bool pin){
      if(!next&&anchored){SetShown(false);return;}
      dwell.Stop();leave.Stop();locked=pin&&next;inspect=-1;
      if(open!=next){
        if(next){
          restoreX=Left;restoreY=Top;
          Left-=(FullWidth-Width)/2;
        }
        open=next;
        Width=open?FullWidth:SmallWidth;Height=open?FullHeight:SmallHeight;
        if(!open){Left=restoreX;Top=restoreY;}
        Constrain();SetShape();ControlsForState();View();
      }
      Repaint();
    }
    void Down(object sender,MouseButtonEventArgs e){
      if(e.ChangedButton!=MouseButton.Left||e.Handled)return;
      var point=e.GetPosition(face);if(open&&point.Y>55)return;
      dwell.Stop();leave.Stop();
      down=PointToScreen(e.GetPosition(this));anchor=new Point(Left,Top);
      dragging=false;pressed=CaptureMouse();e.Handled=true;
    }
    void Move(object sender,MouseEventArgs e){
      if(pressed&&e.LeftButton==MouseButtonState.Pressed){
        Point p=PointToScreen(e.GetPosition(this));Vector v=p-down;
        double k=Scale();
        if(!dragging&&v.Length<4*k)return;
        dragging=true;
        Left=anchor.X+v.X/k;Top=anchor.Y+v.Y/k;
        Constrain();
        if(open){locked=true;restoreX=Left+(Width-SmallWidth)/2;restoreY=Top;}
        return;
      }
      var pt=e.GetPosition(face);
      if(Math.Abs(pt.X-glint)>4){glint=pt.X;plate.InvalidateVisual();}
      if(open){
        double x=pt.X>=14&&pt.X<=358&&pt.Y>=(tokens?196:235)&&pt.Y<=343?
          Math.Max(0,Math.Min(1,tokens?(pt.X-57)/279:(pt.X-43)/303)):-1;
        if(x!=inspect){inspect=x;face.InvalidateVisual();}
      }
      face.Cursor=!open||pt.Y<54?Cursors.SizeAll:inspect>=0?Cursors.Cross:Cursors.Arrow;
    }
    void Up(object sender,MouseButtonEventArgs e){
      if(!pressed)return;
      bool moved=dragging;pressed=dragging=false;ReleaseMouseCapture();e.Handled=true;
      if(!moved)Expand(!locked,!locked);
      else{Constrain();Repaint();}
    }
    void Keys(object sender,KeyEventArgs e){
      if(e.Key==Key.Escape)Expand(false,false);
      else if(e.Key==Key.Enter&&!(e.OriginalSource is Button))Expand(!locked,!locked);
      else if(e.Key==Key.F5)send("refresh-current");
      else if(open&&tokens&&(e.Key==Key.PageUp||e.Key==Key.PageDown))ShiftWeek(e.Key==Key.PageUp?1:-1);
      else if(e.Key==Key.Home)Home();
      else if(e.Key==Key.D1||e.Key==Key.D2)SelectSlot(e.Key==Key.D1?0:1);
      else if(e.Key==Key.Left||e.Key==Key.Right||e.Key==Key.Up||e.Key==Key.Down){
        int by=(Keyboard.Modifiers&ModifierKeys.Shift)!=0?20:4;
        Left+=e.Key==Key.Left?-by:e.Key==Key.Right?by:0;
        Top+=e.Key==Key.Up?-by:e.Key==Key.Down?by:0;
        Constrain();restoreX=Left+(Width-SmallWidth)/2;restoreY=Top;
      }else return;
      e.Handled=true;
    }
    void SelectSlot(int i){
      if((!dual&&i==1)||i<0||i>1)return;
      slot=i;inspect=-1;locked=open;View();Repaint();
    }
    void SetInkShadow(){
      face.Effect=new DropShadowEffect{Color=light?Colors.White:Colors.Black,
        ShadowDepth=light?.5:.9,BlurRadius=light?3.5:4.3,Direction=270,Opacity=.88,
        RenderingBias=RenderingBias.Quality};
    }
    internal void Flip(){autoInk=false;light=!light;SetInkShadow();Repaint();}
    void StopBackdrop(){
      if(backdrop!=null){backdrop.Dispose();backdrop=null;}
    }
    void SyncBackdrop(){
      if(retiring||!IsVisible||Opacity<=0||finish<3||SystemParameters.HighContrast){StopBackdrop();return;}
      if(materialFailed)return;
      if(backdrop!=null){backdrop.Update();return;}
      try{backdrop=new MonitorBackdrop(this,()=>{materialFailed=true;StopBackdrop();Repaint();});}
      catch{materialFailed=true;}
    }
    void StopLens(){
      if(lens!=null){lens.Dispose();lens=null;plate.InvalidateVisual();}
    }
    void Fallback(){
      StopLens();finish=4;SyncBackdrop();Repaint();if(fallback!=null)fallback();
    }
    void SyncLens(){
      if(retiring||!IsVisible||finish!=3||SystemParameters.HighContrast){StopLens();return;}
      if(lens!=null||starting)return;
      if(new WindowInteropHelper(this).Handle==IntPtr.Zero)return;
      starting=true;
      try{
        lens=new LocalLens(this,day=>{
          if(autoInk&&day!=light){light=day;SetInkShadow();face.InvalidateVisual();}
          plate.InvalidateVisual();
        },Fallback);
        if(!lens.Active)Fallback();
      }catch{Fallback();}finally{starting=false;}
    }
    internal void Finish(int n){
      if(n<0||n>4)return;
      if(n==3)autoInk=true;
      finish=n;materialFailed=false;ApplyGlass();SyncBackdrop();SyncLens();Repaint();
    }
    void InitMenu(){
      var menu=new ContextMenu();
      Action<string,Action> item=(text,run)=>{
        var opt=new MenuItem{Header=text};opt.Click+=(s,e)=>run();menu.Items.Add(opt);
      };
      item("展开 / 收起",()=>Expand(!open,!open));
      item("切换深色 / 白色文字",Flip);
      item("Token Monitor 玻璃 · 关闭采样",()=>Finish(4));
      item("Token Monitor + 彩边折射 · 本机采样窗下画面",()=>Finish(3));
      item("清透玻璃 · 关闭采样",()=>Finish(0));
      item("增强对比",()=>Finish(1));
      item("系统磨砂",()=>Finish(2));
      if(!anchored){
        item("切换置顶",()=>{Topmost=!Topmost;if(backdrop!=null)backdrop.Update();});
        item("回到屏幕右上方",Home);
      }
      item("刷新当前账号",()=>send("refresh-current"));
      menu.Items.Add(new Separator());
      item("隐藏到托盘",()=>SetShown(false));
      item("停止并退出",quit);
      menu.Opened+=(s,e)=>{dwell.Stop();leave.Stop();};
      menu.Closed+=(s,e)=>{if(!retiring&&!locked&&!IsMouseOver)leave.Start();};
      ContextMenu=menu;
    }
    // Real transparent buttons give the custom-drawn controls native hit
    // testing, keyboard focus and accessible names without stock chrome.
    void ActionAt(string id,string title,double x,double y,double w,double h,Action run){
      var button=new Button{Width=w,Height=h,Opacity=0,Cursor=Cursors.Hand,ToolTip=title,Content=title};
      Canvas.SetLeft(button,x);Canvas.SetTop(button,y);
      AutomationProperties.SetName(button,title);
      button.Click+=(s,e)=>{dwell.Stop();run();};
      button.MouseEnter+=(s,e)=>{hover=id;face.InvalidateVisual();};
      button.MouseLeave+=(s,e)=>{hover="";face.InvalidateVisual();};
      button.GotKeyboardFocus+=(s,e)=>face.InvalidateVisual();
      button.LostKeyboardFocus+=(s,e)=>face.InvalidateVisual();
      face.Children.Add(button);buttons[id]=button;
    }
    void ControlsForState(){
      buttons.Clear();face.Children.Clear();hover="";
      if(!open)return;
      ActionAt("quota","剩余额度",32,10,74,34,()=>SelectMetric(false));
      ActionAt("tokens","Token 使用量",106,10,99,34,()=>SelectMetric(true));
      ActionAt("theme","切换深色或白色文字",212,10,34,34,Flip);
      ActionAt("refresh","刷新当前账号",250,10,34,34,()=>send("refresh-current"));
      ActionAt("pin","固定或取消固定展开面板",288,10,34,34,()=>{
        locked=!locked;Repaint();
      });
      ActionAt("close","收起",326,10,34,34,()=>Expand(false,false));
      if(dual){
        ActionAt("a","查看主号",20,56,166,34,()=>SelectSlot(0));
        ActionAt("b","查看副号",186,56,166,34,()=>SelectSlot(1));
      }
      if(tokens){UsageControls();return;}
      ActionAt("group","切换额度组",18,94,336,101,()=>{
        var p=Current;if(p==null||p.total<2)return;
        selectedGroup[slot]=(p.index+1)%p.total;locked=true;View();
      });
      foreach(int n in new[]{3,24,168}){
        int h=n;
        ActionAt("h"+h,h==168?"7 天":h+" 小时",184+(n==3?0:n==24?1:2)*56,204,56,28,
          ()=>{hours=h;locked=true;inspect=-1;View();Repaint();});
      }
    }
    internal sealed class Surface : Canvas {
      readonly GlassWindow owner;
      internal Surface(GlassWindow o){owner=o;}
      protected override void OnRender(DrawingContext dc){base.OnRender(dc);owner.Paint(dc);}
    }
    internal sealed class Layer : FrameworkElement {
      readonly GlassWindow owner;
      internal Layer(GlassWindow o){owner=o;IsHitTestVisible=false;}
      protected override void OnRender(DrawingContext d){owner.Backdrop(d,owner.Width,owner.Height);}
    }

    // All geometry is in logical pixels. The compositor supplies live background
    // blur. The two gradient rims and edge lights are drawn independently.
    static readonly CultureInfo zh=CultureInfo.GetCultureInfo("zh-CN");
    static readonly FontFamily family=new FontFamily("Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI");
    static readonly FontFamily numbers=new FontFamily("Segoe UI Variable Display, Segoe UI, Microsoft YaHei UI");
    static readonly Dictionary<string,Brush> palette=new Dictionary<string,Brush>();
    static readonly Dictionary<string,Geometry> glyphs=new Dictionary<string,Geometry>();
    static Color C(string color){return (Color)ColorConverter.ConvertFromString("#"+color);}
    static Brush B(string color){
      Brush b;
      if(!palette.TryGetValue(color,out b)){b=new SolidColorBrush(C(color));b.Freeze();palette[color]=b;}
      return b;
    }
    static LinearGradientBrush Gradient(string a,string b,double angle){
      var g=new LinearGradientBrush(C(a),C(b),angle);g.Freeze();return g;
    }
    static Pen Stroke(Brush b,double width){
      var p=new Pen(b,width){StartLineCap=PenLineCap.Round,EndLineCap=PenLineCap.Round,LineJoin=PenLineJoin.Round};
      p.Freeze();return p;
    }
    Brush Ink {get{return B(light?"10141B":"FFFFFF");}}
    Brush Soft {get{return B(light?"22282F":"F7F8FA");}}
    Brush Muted {get{return B(light?"363C43":"E9ECF2");}}
    Brush Line {get{return B(light?"23172E48":"32FFFFFF");}}
    Brush Accent(int i){return B(i==0?(light?"007F78":"94FFEC"):(light?"4059BE":"BACFFF"));}
    Brush Tone(QuotaPeriod w,int i){return LeftOf(w)<=10?B(light?"B54D13":"FFD18E"):Accent(i);}
    DrawingContext dc;
    void RectFill(Brush b,double x,double y,double w,double h,double r){
      if(w>0&&h>0)dc.DrawRoundedRectangle(b,null,new Rect(x,y,w,h),r,r);
    }
    void Text(string text,double x,double y,double size,Brush brush,bool bold=false,int align=0,double max=0){
      if(String.IsNullOrEmpty(text))return;
      var tf=new Typeface(size>=19?numbers:family,FontStyles.Normal,bold?FontWeights.SemiBold:FontWeights.Normal,FontStretches.Normal);
      var ft=new FormattedText(text,zh,FlowDirection.LeftToRight,tf,size,brush,Scale());
      if(max>0&&ft.Width>max){ft.MaxTextWidth=max;ft.MaxLineCount=1;ft.Trimming=TextTrimming.CharacterEllipsis;}
      double left=x-(align==0?0:align==1?ft.Width/2:ft.Width);
      if(finish==0||finish==3||finish==4){
        ft.SetForegroundBrush(B(light?"9FFFFFFF":"9706080E"));
        dc.DrawText(ft,new Point(left,y-ft.Height/2+.7));
        ft.SetForegroundBrush(brush);
      }
      dc.DrawText(ft,new Point(left,y-ft.Height/2));
    }
    void Dot(double x,double y,double r,Brush b){dc.DrawEllipse(b,null,new Point(x,y),r,r);}
    void LineTo(double x1,double y1,double x2,double y2,Brush b,double w=1){
      dc.DrawLine(Stroke(b,w),new Point(x1,y1),new Point(x2,y2));
    }
    void Glyph(string data,double x,double y,Brush b,double k=1){
      Geometry g;
      if(!glyphs.TryGetValue(data,out g)){g=Geometry.Parse(data);g.Freeze();glyphs[data]=g;}
      dc.PushTransform(new TranslateTransform(x-10*k,y-10*k));dc.PushTransform(new ScaleTransform(k,k));
      dc.DrawGeometry(null,Stroke(b,1.6),g);dc.Pop();dc.Pop();
    }
    void Ring(double x,double y,int? value,Brush b,double radius=10){
      dc.DrawEllipse(null,Stroke(Line,3.2),new Point(x,y),radius,radius);
      if(!value.HasValue){Dot(x,y,1.5,Muted);return;}
      if(value<=0)return;
      if(value>=100){dc.DrawEllipse(null,Stroke(b,3.2),new Point(x,y),radius,radius);return;}
      var arc=new StreamGeometry();double a=Math.PI*2*value.Value/100;
      using(var ctx=arc.Open()){
        ctx.BeginFigure(new Point(x,y-radius),false,false);
        ctx.ArcTo(new Point(x+radius*Math.Sin(a),y-radius*Math.Cos(a)),new Size(radius,radius),0,a>Math.PI,SweepDirection.Clockwise,true,false);
      }
      arc.Freeze();dc.DrawGeometry(null,Stroke(b,3.2),arc);
    }
    void Backdrop(DrawingContext d,double w,double h){
      double r=open?28:h/2;
      var bounds=new Rect(.4,.4,w-.8,h-.8);
      // In clear mode only a neutral, 8% (compact) or 16% (expanded)
      // wash sits between the text and the actual desktop. Keep the face
      // unblurred and reserve the high-intensity reflections for the bevel.
      string tint=light?(open?"2AFFFFFF":"16FFFFFF"):(open?"29000000":"14000000");
      if(finish==4)tint=light?"59FFFFFF":"59303438";
      if(materialFailed&&finish==4)tint=light?"C2FAFBFC":"C0303438";
      if(finish==1)tint=light?"89FFFFFF":"7204080E";
      if(finish==2)tint=light?(blurred?"6DFFFFFF":"F4FAFBFD"):(blurred?"59090C12":"F41C212C");
      if(SystemParameters.HighContrast)tint=light?"FFFFFFFF":"FF000000";
      if(lens!=null&&lens.Image!=null)
        d.DrawImage(lens.Image,new Rect(0,0,w,h));
      d.DrawRoundedRectangle(B(tint),null,bounds,r,r);
      d.PushClip(new RectangleGeometry(bounds,r,r));
      var sheen=new LinearGradientBrush{StartPoint=new Point(.28,0),EndPoint=new Point(.64,1)};
      sheen.GradientStops.Add(new GradientStop(C("1AFFFFFF"),0));
      sheen.GradientStops.Add(new GradientStop(C("02FFFFFF"),.26));
      sheen.GradientStops.Add(new GradientStop(C("00FFFFFF"),.68));
      sheen.GradientStops.Add(new GradientStop(C("0DFFFFFF"),1));
      d.DrawRoundedRectangle(sheen,null,bounds,r,r);
      if(glint>=0){
        var glow=new RadialGradientBrush(C("83FFFFFF"),C("00FFFFFF"));
        d.DrawEllipse(glow,null,new Point(glint,1.2),w*.24,3.2);
        d.DrawEllipse(new RadialGradientBrush(C("27FFFFFF"),C("00FFFFFF")),null,new Point(glint,0),w*.35,open?53:25);
        d.DrawEllipse(glow,null,new Point(w-glint,h-1),w*.15,2);
      }
      d.Pop();
      d.DrawImage(rim.Texture(w,h,r,Scale()),new Rect(0,0,w,h));
    }
    void Grip(double x,double y){
      for(int i=0;i<2;i++)for(int j=0;j<3;j++)Dot(x+i*4,y-5+j*5,1.15,Muted);
    }
    void Mini(){
      Grip(17,26);
      var rows=Periods(Current);
      int count=dual||rows.Length>1?2:1;
      double cell=(Width-72)/count;
      for(int i=0;i<count;i++){
        var p=dual?Profile(i):Current;
        var w=dual?First(p):rows.Length>i?rows[i]:null;
        double x=32+i*cell;
        if(i==1)LineTo(x-3,15,x-3,37,Line);
        Ring(x+15,26,LeftOf(w),Tone(w,i),10.5);
        string label=dual?(i==0?"主号":"副号")+(w==null?"":" · "+Label(w.mins)):(w==null?"主号":Label(w.mins)+"额度");
        Text(label,x+35,15.5,10.7,Soft,false,0,cell-38);
        int? left=LeftOf(w);
        string number=left.HasValue?Percent(left):p==null||p.busy?"读取中":p.error=="duplicate"?"已重复":p.error=="login"?"未登录":"—";
        Text(number,x+34,33,left.HasValue?19:13,Ink,true,0,cell-36);
      }
      Dot(Width-25,26,13,B(light?"1A172E48":"19FFFFFF"));
      Glyph("M5 8 L10 13 L15 8",Width-25,26,Ink,.92);
    }
    bool Hot(string id){return hover==id||buttons.ContainsKey(id)&&buttons[id].IsKeyboardFocused;}
    void Cap(string id,double x,string mark,bool active=false){
      Brush bg=active?B(light?"30138A8B":"3650DACD"):Hot(id)?B(light?"25FFFFFF":"36FFFFFF"):B(light?"4EFFFFFF":"15FFFFFF");
      Dot(x,27,15,bg);Glyph(mark,x,27,active?Accent(0):Ink,.91);
    }
    string Problem(ProfileView p){
      if(p==null)return "正在启动官方额度查询…";
      switch(p.error){
        case "login":return "请先登录对应的 Codex 账号";
        case "owner":return "账号发生变化，正在重新核对";
        case "limited":return "平台限流，稍后自动重试";
        case "duplicate":return "与主号重复，已隐藏这份额度";
        case "timeout":return "本次读取超时，稍后自动重试";
        case "missing":return "尚未配置这个账号";
        case "unsupported":return "该登录方式未提供额度";
        case "":case null:break;
        default:return "暂时无法读取，稍后自动重试";
      }
      if(p.blocked)return "平台已限制使用，请以官方提示为准";
      if(!String.IsNullOrEmpty(frame.warning))return "本机历史异常，请在托盘查看状态";
      if(p.at==0&&p.busy)return "正在读取，首次启动可能需要约 1 分钟";
      if(Periods(p).Length==0)return "平台暂无额度窗口";
      if(p.windows.Any(w=>w.reset<=time))return "等待平台确认重置";
      if(p.windows.Any(w=>LeftOf(w)==null))return "读数缺失或已过期，等待更新";
      return "";
    }
    void Hero(ProfileView p){
      var periods=Periods(p);
      bool multi=periods.Length>1;
      int n=multi?2:1;
      for(int i=0;i<n;i++){
        var w=periods.Length>i?periods[i]:null;
        int? value=LeftOf(w);
        double x=21+i*174,right=multi?x+156:351;
        Brush color=Tone(w,multi?i:slot);
        string label=w==null?"剩余额度":Label(w.mins)+"额度剩余";
        if(p!=null&&p.total>1)label+="   "+p.group+"  ›";
        Text(label,x,110,12,Soft,true,0,right-x);
        Text(Percent(value),x-1,141,multi?30:36,Ink,true);
        if(!multi){
          if(value.HasValue&&w.reset.HasValue){
            Text("还剩 "+Countdown(w.reset.Value-time),right,130,14,Ink,true,2,218);
            Text(DateLabel(w.reset.Value)+" 重置",right,152,12,Soft,false,2);
          }else Text(Problem(p),right,143,12,Soft,false,2,235);
        }
        double y=multi?164:176;
        RectFill(Line,x,y,right-x,6,3);
        if(value.HasValue&&value>0){
          RectFill(Gradient(((SolidColorBrush)color).Color.ToString().Substring(1),light?"4895CF":i==1||!multi&&slot==1?"DFCCFF":"B1F9ED",0),
            x,y,(right-x)*value.Value/100.0,6,3);
        }
        if(multi)Text(value.HasValue&&w.reset.HasValue?DateLabel(w.reset.Value)+" 重置":"重置时间未知",
          x,185,11.5,Soft);
      }
    }
    void Tabs(){
      RectFill(B(light?"11152A49":"250B1528"),20,56,332,34,17);
      for(int i=0;i<(dual?2:1);i++){
        string id=i==0?"a":"b";
        double x=22+166*i,width=dual?162:328;
        var p=Profile(i);var w=First(p);
        if(i==slot||Hot(id))RectFill(i==slot?B(light?"B7FFFFFF":"2DFFFFFF"):B("12FFFFFF"),x,58,width,30,15);
        Dot(x+16,73,3.75,Accent(i));
        Text(i==0?"主号":"副号",x+28,73,13,Ink,i==slot);
        string amount=w==null||LeftOf(w)==null?p==null||p.busy?"读取中…":"—":Label(w.mins)+"  "+Percent(LeftOf(w));
        if(tokens&&w!=null&&LeftOf(w)!=null)amount=Label(w.mins)+"剩 "+Percent(LeftOf(w));
        Text(amount,x+width-14,73,12.5,Soft,true,2,dual?91:210);
      }
    }
    void Graph(ProfileView p){
      var rows=Periods(p);
      Text("额度变化",21,218,13.2,Ink,true);
      RectFill(B(light?"17112A40":"260A1425"),184,204,168,28,14);
      for(int i=0;i<3;i++){
        int hr=i==0?3:i==1?24:168;bool chosen=hours==hr;
        double xx=184+i*56;
        if(chosen||Hot("h"+hr))RectFill(chosen?B(light?"CBFFFFFF":"37FFFFFF"):B("12FFFFFF"),xx+2,206,52,24,12);
        Text(hr==168?"7 天":hr+" 小时",xx+28,218,11.6,chosen?Ink:Soft,chosen,1);
      }
      const double x=44,y=248,tw=303,th=66;
      long span=hours*3600000L,begin=time-span;
      Func<long,double> X=t=>x+Math.Min(1,Math.Max(0,(t-begin)/(double)span))*tw;
      Func<long,double> Y=v=>y+th*(1-v/100.0);
      for(int j=0;j<3;j++){
        double yy=y+th*j/2;
        Text((100-50*j).ToString(),36,yy,10.5,Muted,false,2);
        for(int k=0;k<tw;k+=6)LineTo(x+k,yy,x+k+2.5,yy,Line,.8);
      }
      for(int j=0;j<4;j++)Text(Local(begin+span*j/3).ToString(hours==168?"M/d":"HH:mm"),
        x+tw*j/3,330,10.5,Muted,false,j==0?0:j==3?2:1);
      int count=0;
      string cursor="";
      long distance=long.MaxValue,selected=0;
      var dots=new List<Tuple<long[],Brush>>();
      bool historical=p!=null&&(!String.IsNullOrEmpty(p.error)||rows.All(w=>!LeftOf(w).HasValue));
      if(frame!=null&&frame.hours==hours&&frame.slot==slot)for(int i=0;i<rows.Length;i++){
        var w=rows[i];
        Brush tone=Tone(w,rows.Length==1?slot:i);
        if(w.points==null)continue;
        var samples=w.points.Where(a=>a.Length>=4&&a[0]>=begin&&a[0]<=time+5000).ToArray();
        int len=samples.Length;count=Math.Max(count,len);
        int first=0;
        while(first<len){
          int end=first+1;
          while(end<len&&samples[end][3]==0)end++;
          var startPt=new Point(X(samples[first][0]),Y(samples[first][1]));
          if(end-first>1){
            var shape=new StreamGeometry();
            using(var ctx=shape.Open()){
              ctx.BeginFigure(startPt,true,false);
              for(int j=first+1;j<end;j++)ctx.LineTo(new Point(X(samples[j][0]),Y(samples[j][1])),true,false);
              ctx.LineTo(new Point(X(samples[end-1][0]),y+th),false,false);
              ctx.LineTo(new Point(startPt.X,y+th),false,false);
            }
            var rgb=((SolidColorBrush)tone).Color.ToString().Substring(3);
            dc.DrawGeometry(Gradient("49"+rgb,"02"+rgb,90),Stroke(tone,2.2),shape);
          }else Dot(startPt.X,startPt.Y,2.7,tone);
          first=end;
        }
        if(len>0){
          long[] best=samples[len-1];
          if(inspect>=0){
            long target=begin+(long)(span*inspect);
            best=samples.OrderBy(a=>Math.Abs(a[0]-target)).First();
            long d=Math.Abs(best[0]-target);
            if(d<distance){distance=d;selected=best[0];}
          }
          dots.Add(Tuple.Create(best,tone));
        }
      }
      if(inspect>=0&&selected>0){
        LineTo(X(selected),y-3,X(selected),y+th,Muted);
        cursor=Local(selected).ToString("M/d HH:mm:ss")+"    "+
          String.Join("   /   ",dots.Where(a=>a.Item1[0]==selected).Select(a=>a.Item1[1]+"%"));
      }
      foreach(var pair in dots){
        var pt=pair.Item1;
        dc.PushOpacity(.23);Dot(X(pt[0]),Y(pt[1]),6.2,pair.Item2);dc.Pop();
        Dot(X(pt[0]),Y(pt[1]),3.3,pair.Item2);
      }
      if(count<2){
        string msg=count==1?"已记录首个采样点":p!=null&&p.busy?"正在读取额度…":"暂无采样";
        RectFill(B(light?"E3F0F5FA":"AD273446"),128,269,133,24,12);
        Text(msg,194.5,281,11.4,Soft,false,1);
      }
      LineTo(21,346,351,346,Line);
      string problem=Problem(p);
      string status=problem;
      if(!String.IsNullOrEmpty(cursor))status=(historical?"历史  ":"")+cursor;
      else if(status.Length==0){
        var eta=rows.FirstOrDefault(w=>w.eta>time);
        var data=rows.FirstOrDefault(w=>w.pace.HasValue);
        if(eta!=null)status=Label(eta.mins)+"额度约 "+Countdown(eta.eta.Value-time)+"后用尽";
        else if(data!=null)status=Label(data.mins)+"额度  "+data.pace.Value.ToString("0.#")+" 点/时";
        else status="连续采样满 10 分钟后显示速度";
      }
      bool updated=p!=null&&p.at>0;
      Dot(24,365,2.8,problem.Length==0?Accent(slot):Muted);
      Text(status,34,365,11.5,Soft,false,0,updated?232:315);
      if(updated)Text(p.busy?"更新中…":Local(p.at).ToString("HH:mm")+" 更新",351,365,11.5,Muted,false,2);
    }
    void Paint(DrawingContext d){
      dc=d;time=Now;
      if(!open)Mini();
      else{
        Grip(19,27);
        MetricTabs();
        Cap("theme",229,light?"M16.9 12.7 A7.4 7.4 0 0 1 7.3 3.1 A7.5 7.5 0 1 0 16.9 12.7 Z":
          "M14 10 A4 4 0 1 1 6 10 A4 4 0 1 1 14 10 M10 1 L10 3 M10 17 L10 19 M1 10 L3 10 M17 10 L19 10 M3.5 3.5 L5 5 M15 15 L16.5 16.5 M15 5 L16.5 3.5 M3.5 16.5 L5 15");
        Cap("refresh",267,"M16.9 9 A7 7 0 1 0 16.6 13 M17 4 L17 9 L12 9");
        Cap("pin",305,"M6 3 L14 3 L13 6 L13 9 L16 12 L4 12 L7 9 L7 6 Z M10 12 L10 18",locked);
        Cap("close",343,"M5 12 L10 7 L15 12");
        Tabs();
        if(tokens)DrawUsage(Current);
        else{Hero(Current);Graph(Current);}
        foreach(var b in buttons.Values)if(b.IsKeyboardFocused)
          d.DrawRoundedRectangle(null,Stroke(Accent(0),1.2),new Rect(Canvas.GetLeft(b),Canvas.GetTop(b),b.Width,b.Height),14,14);
      }
      dc=null;
    }
  }
}
