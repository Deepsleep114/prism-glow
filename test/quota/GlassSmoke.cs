// WCE · GPL-3.0-only · Native window test. Only generated data, no account access.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using WceQuota;

class GlassSmoke {
  static void Check(bool ok,string name){if(!ok)throw new Exception(name);}
  static void Tick(){
    var f=new DispatcherFrame();
    Dispatcher.CurrentDispatcher.BeginInvoke(DispatcherPriority.ApplicationIdle,
      new Action(()=>f.Continue=false));
    Dispatcher.PushFrame(f);
  }
  static long stamp=(long)(DateTime.UtcNow-new DateTime(1970,1,1)).TotalMilliseconds;
  static object Period(bool shortPeriod,int end,int count){
    long reset=stamp+(shortPeriod?6378000:540000000);
    var pts=new List<long[]>();
    for(int i=count-1;i>=0;i--){
      pts.Add(new long[]{stamp-i*120000,Math.Min(100,end+(int)Math.Floor(i*.19+Math.Max(i-45,0)*.17)),reset,i==count-1?1:0});
    }
    return new {mins=shortPeriod?300:10080,left=end,at=stamp,reset=reset,points=pts,pace=count>10?(double?)6.3:null};
  }
  static object P(bool full,int end,int count){
    var windows=new List<object>();
    if(full)windows.Add(Period(true,79,count));
    windows.Add(Period(false,end,count));
    return new {at=stamp,next=stamp,busy=false,error="",blocked=false,group="Codex",index=0,total=1,windows=windows};
  }
  static string Sample(bool full,int count,int slot){
    return new JavaScriptSerializer().Serialize(new {slot=slot,hours=3,now=stamp,profiles=new[]{P(full,68,count),P(false,42,count)}});
  }
  static void Save(GlassWindow w,string path){
    Tick();var view=(FrameworkElement)w.Content;view.UpdateLayout();
    Check(Math.Abs(view.ActualWidth-w.Width)<1&&Math.Abs(view.ActualHeight-w.Height)<1,"bounds");
    var bmp=new RenderTargetBitmap((int)w.Width*2,(int)w.Height*2,192,192,PixelFormats.Pbgra32);
    bmp.Render(view);
    var enc=new PngBitmapEncoder();enc.Frames.Add(BitmapFrame.Create(bmp));
    using(var f=File.Create(path+".png"))enc.Save(f);
    Console.WriteLine(Path.GetFileName(path)+" "+w.Width+"x"+w.Height+" blur="+w.Frost);
  }
  static object Call(GlassWindow w,string name,params object[] args){
    return typeof(GlassWindow).GetMethod(name,BindingFlags.Instance|BindingFlags.NonPublic).Invoke(w,args);
  }
  static void Click(GlassWindow w,string name,double x,double y){
    Tick();
    var controls=(Dictionary<string,Button>)typeof(GlassWindow)
      .GetField("buttons",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(w);
    var button=controls[name];
    var hit=(DependencyObject)((UIElement)w.Content).InputHitTest(new Point(x,y));
    while(hit!=null&&hit!=button)hit=VisualTreeHelper.GetParent(hit);
    Check(hit==button,"button not reachable "+name);
    button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    Tick();
  }
  static void OpticsTest(){
    foreach(int scale in new[]{1,2,3}){
      int width=278*scale,height=52*scale;
      var map=new LensMap(width,height,scale,26);
      int[] src=new int[width*height],result=new int[width*height];
      for(int i=0;i<src.Length;i++)src[i]=(i/width/scale)%8<4?0:0xffffff;
      Check(map.Shade(src,result),"first frame");Check(!map.Shade(src,result),"static frame");
      Check(result[0]==0&&result[width*height/2+width/2]==0,"unmodified center and corner");
      int displaced=0,dispersed=0;
      for(int j=0;j<height/2;j++){
        int i=width*j+width/2,c=result[i];
        if((c>>24&255)<180)continue;
        if(Math.Abs((c>>8&255)-(src[i]&255))>96)displaced++;
        if(Math.Abs((c>>16&255)-(c&255))>80)dispersed++;
      }
      Check(displaced>0&&dispersed>0,"refraction and colour separation");
      Console.WriteLine("scale "+scale+" bend="+displaced+" dispersion="+dispersed);
    }
  }
  [STAThread] public static int Main(string[] args){
    OpticsTest();
    var dir=Path.GetFullPath(args[0]);Directory.CreateDirectory(dir);
    var sent=new List<string>();var w=new GlassWindow(true,sent.Add,()=>{});
    w.Topmost=false;w.ShowActivated=false;w.Opacity=0;
    w.Show();Tick();w.Accept(Sample(false,1,0));Save(w,Path.Combine(dir,"compact"));
    Call(w,"Expand",true,true);Check(w.Expanded,"expand");
    Save(w,Path.Combine(dir,"first"));
    w.Accept(Sample(false,91,0));Save(w,Path.Combine(dir,"dark"));
    Click(w,"theme",229,27);Check(w.Day,"day");Save(w,Path.Combine(dir,"light"));
    Click(w,"b",268,73);Check(w.Account==1,"select");
    w.Accept(Sample(false,91,1));Save(w,Path.Combine(dir,"secondary"));
    Click(w,"a",98,73);w.Accept(Sample(true,91,0));Save(w,Path.Combine(dir,"both"));
    Click(w,"h168",322,218);Check(sent.Contains("view 0 168 1 0"),"range");
    Click(w,"refresh",267,27);Check(sent.Contains("refresh-current"),"refresh");
    Click(w,"close",343,27);Check(!w.Expanded,"collapse button");
    w.Left=-90000;w.Top=-90000;Call(w,"Constrain");Check(w.Left> -90000&&w.Top> -90000,"clamp");
    w.Home();Check(!w.Expanded,"collapse");Save(w,Path.Combine(dir,"compact-light"));
    w.SetShown(false);Tick();Check(!w.IsVisible&&sent.Contains("hide"),"hide");
    w.SetShown(true);Tick();Check(w.IsVisible&&sent.Contains("show"),"show");
    Check(sent.Contains("view 1 3 1 0"),"selection command");
    w.Shutdown();Tick();Check(!w.IsVisible,"close");
    Console.WriteLine("OK");return 0;
  }
}
