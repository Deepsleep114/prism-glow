// GPL-3.0-only · Explicitly run only on a test desktop. Creates a colour card
// behind the widget, checks the optical change in memory, never saves pixels.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using System.Windows.Interop;
using WceQuota;
class OpticalCheck {
  static void Delay(int ms){
    var loop=new DispatcherFrame();
    var timer=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(ms)};
    timer.Tick+=(s,e)=>{timer.Stop();loop.Continue=false;};
    timer.Start();Dispatcher.PushFrame(loop);
  }
  static void Test(bool ok,string why){if(!ok)throw new Exception(why);}
  static bool Sample(GlassWindow window,bool red){
    var field=typeof(GlassWindow).GetField("lens",BindingFlags.Instance|BindingFlags.NonPublic);
    var lens=(LocalLens)field.GetValue(window);
    if(lens==null||lens.Image==null)return false;
    var frame=(BitmapSource)lens.Image;
    int[] pixel=new int[1];
    frame.CopyPixels(new Int32Rect(frame.PixelWidth/2,(int)(frame.PixelHeight*.10),1,1),pixel,4,0);
    int r=(pixel[0]>>16)&255,b=pixel[0]&255;
    return (red?r-b:b-r)>60;
  }
  [STAThread]static int Main(string[] args){
    if(args.Length!=1||args[0]!="--test-on-desktop")return 4;
    var bg=new System.Windows.Window{Title="折射测试色卡",WindowStyle=WindowStyle.None,ResizeMode=ResizeMode.NoResize,
      Background=Brushes.Crimson,Width=332,Height=128,Topmost=true,ShowInTaskbar=false,ShowActivated=false};
    var app=new System.Windows.Application{ShutdownMode=ShutdownMode.OnExplicitShutdown};
    var work=SystemParameters.WorkArea;
    bg.Left=work.Left+80;bg.Top=work.Top+90;bg.Show();
    var w=new GlassWindow(true,x=>{},()=>{},true,()=>Console.WriteLine("fallback"));
    try{
      w.Owner=bg;w.Left=bg.Left+24;w.Top=bg.Top+37;w.Show();Delay(1150);
      Console.WriteLine("backdrop="+w.HasBackdrop+" lens="+w.HasRefraction+" red="+Sample(w,true));
      Test(w.HasBackdrop,"token-monitor-background");
      Test(w.HasRefraction&&Sample(w,true),"background-red");
      bg.Background=Brushes.RoyalBlue;Delay(740);
      Console.WriteLine("blue="+Sample(w,false));Test(Sample(w,false),"background-blue");
      w.SetShown(false);Delay(150);Test(!w.HasRefraction&&!w.HasBackdrop,"pause");
      w.SetShown(true);Delay(950);Test(w.HasRefraction&&w.HasBackdrop,"resume");
      w.Finish(4);Delay(180);Test(!w.HasRefraction&&w.HasBackdrop,"host-only");
      w.Finish(0);Delay(80);Test(!w.HasRefraction&&!w.HasBackdrop,"off");
      w.SetShown(false);bg.Hide();
      var popup=new GlassWindow(true,x=>{},()=>{},true,null,true);
      try{
        Test(!popup.IsVisible&&!popup.HasRefraction&&!popup.HasBackdrop,"quiet before click");
        var scale=VisualTreeHelper.GetDpi(bg).DpiScaleX;
        int x=(int)(work.Right*scale-190),y=(int)(work.Top*scale+70);
        popup.PopupAt(x,y);
        Delay(900);Test(popup.Expanded&&popup.IsVisible&&popup.HasBackdrop&&popup.HasRefraction,"button popup");
        var edge=popup.PointToScreen(new Point(popup.Width,0));
        Console.WriteLine("popup placement delta "+Math.Abs(x-edge.X)+" "+Math.Abs(y-edge.Y));
        Test(Math.Abs(x-edge.X)<2&&Math.Abs(y-edge.Y)<2,"button anchor");
        popup.SetShown(false);Delay(160);
        Test(!popup.IsVisible&&!popup.HasRefraction&&!popup.HasBackdrop,"no idle material");
        popup.PopupAt(x,y);Delay(790);Test(popup.IsVisible&&popup.HasBackdrop,"reopen");
      }finally{popup.Shutdown();}
      Console.WriteLine("OK live background, hide, resume, opt-out and title button popup");return 0;
    }catch(Exception e){Console.WriteLine(e.Message);return 2;}
    finally{w.Shutdown();bg.Close();app.Shutdown();}
  }
}
