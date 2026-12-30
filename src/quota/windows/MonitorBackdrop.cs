// WCE · GPL-3.0-only · 2026-12-31.
// Parent adapter for Token Monitor's MIT Windows DockBackdrop process.
// Its input consists solely of our HWND, shape, bounds and material opacity.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace WceQuota {
  internal sealed class MonitorBackdrop : IDisposable {
    [StructLayout(LayoutKind.Sequential)] struct Box {public int left,top,right,bottom;}
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Box rect);
    readonly GlassWindow owner;
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly Process child;
    readonly DispatcherTimer safety=new DispatcherTimer();
    readonly IntPtr handle;
    readonly Action failed;
    bool ready,closed,queued;
    string curveKey;
    object[][] commands;
    internal bool Attached {get;private set;}
    internal MonitorBackdrop(GlassWindow window,Action fail){
      owner=window;failed=fail;
      handle=new WindowInteropHelper(owner).Handle;
      var helper=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","TokenMonitor.DockBackdrop.exe");
      if(handle==IntPtr.Zero||!File.Exists(helper))throw new InvalidOperationException("No backdrop helper");
      var info=new ProcessStartInfo(helper,Process.GetCurrentProcess().Id.ToString(CultureInfo.InvariantCulture)){
        UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
        RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
        WorkingDirectory=Path.GetDirectoryName(helper)
      };
      info.EnvironmentVariables.Clear();
      foreach(var key in new[]{"SystemRoot","WINDIR","TEMP","TMP","LOCALAPPDATA","USERPROFILE","SystemDrive","COMSPEC"}){
        string value=Environment.GetEnvironmentVariable(key);
        if(!String.IsNullOrEmpty(value))info.EnvironmentVariables[key]=value;
      }
      child=new Process{StartInfo=info,EnableRaisingEvents=true};
      child.OutputDataReceived+=(s,e)=>{if(e.Data!=null)Dispatch(()=>Reply(e.Data));};
      child.ErrorDataReceived+=(s,e)=>{};
      child.Exited+=(s,e)=>Dispatch(Fail);
      try {
        child.Start();child.BeginOutputReadLine();child.BeginErrorReadLine();
        safety.Interval=TimeSpan.FromSeconds(6);
        safety.Tick+=(s,e)=>{if(!Attached)Fail();else safety.Stop();};
        safety.Start();
      }catch{Dispose();throw;}
    }
    void Dispatch(Action f){
      if(!owner.Dispatcher.HasShutdownStarted)
        owner.Dispatcher.BeginInvoke(new Action(()=>{if(!closed)f();}));
    }
    class Answer {
      public string type{get;set;}
      public int protocol{get;set;}
    }
    void Reply(string raw){
      try{
        var a=json.Deserialize<Answer>(raw);
        if(a.type=="ready"&&a.protocol==1){ready=true;Update();}
        else if(a.type=="attached"){Attached=true;safety.Stop();}
        else Fail();
      }catch{Fail();}
    }
    void Fail(){if(!closed){Dispose();failed();}}
    internal void Update(){
      if(!ready||closed||queued)return;
      queued=true;
      owner.Dispatcher.BeginInvoke(DispatcherPriority.Render,new Action(()=>{
        queued=false;if(!closed)Sync();
      }));
    }
    static object[][] Outline(double w,double h,double r){
      r=Math.Min(r,Math.Min(w,h)/2);
      double c=r*(1-.552284749831);
      return new[]{
        new object[]{"M",r,0},new object[]{"L",w-r,0},new object[]{"C",w-c,0,w,c,w,r},
        new object[]{"L",w,h-r},new object[]{"C",w,h-c,w-c,h,w-r,h},
        new object[]{"L",r,h},new object[]{"C",c,h,0,h-c,0,h-r},
        new object[]{"L",0,r},new object[]{"C",0,c,c,0,r,0},new object[]{"Z"}
      };
    }
    void Sync(){
      try{
        Box bounds;
        if(!GetWindowRect(handle,out bounds))return;
        int w=bounds.right-bounds.left,h=bounds.bottom-bounds.top;
        if(w<10||h<10)return;
        double k=VisualTreeHelper.GetDpi(owner).DpiScaleX;
        double radius=(owner.Expanded?28:26)*k;
        string key=w+"-"+h+"-"+radius.ToString("F2",CultureInfo.InvariantCulture);
        if(key!=curveKey){commands=Outline(w,h,radius);curveKey=key;}
        var update=new {op="update",id="quota",hwnd=handle.ToInt64().ToString(CultureInfo.InvariantCulture),
          x=bounds.left,y=bounds.top,width=w,height=h,shapeKey=key,commands=commands,
          opacity=owner.IsVisible?owner.BackdropStrength:0};
        child.StandardInput.WriteLine(json.Serialize(update));child.StandardInput.Flush();
      }catch{Fail();}
    }
    public void Dispose(){
      if(closed)return;
      closed=true;Attached=false;safety.Stop();
      try{child.StandardInput.Close();}catch{}
      try{if(!child.WaitForExit(700)&&!child.HasExited)child.Kill();}catch{}
      child.Dispose();
    }
  }
}
