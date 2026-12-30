// WCE · Codex quota island · GPL-3.0-only · 2026-12-30.
// Native Windows launcher. No installation, registry writes, login or scheduled tasks.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Reflection;
using System.Runtime.InteropServices;

[assembly: AssemblyTitle("Codex 额度岛 · WCE")]
[assembly: AssemblyDescription("Local, read-only quota companion for Wallpaper Codex Engine")]
[assembly: AssemblyVersion("0.1.0.0")]

namespace WceQuota {
  internal sealed class Window : Form {
    readonly Color fg=Color.FromArgb(238,244,254), soft=Color.FromArgb(186,202,222),
      muted=Color.FromArgb(158,182,209), teal=Color.FromArgb(119,230,212), honey=Color.FromArgb(255,205,137);
    readonly string folder=AppDomain.CurrentDomain.BaseDirectory;
    readonly CheckBox dual,keep,floating,optics;
    GlassWindow glass;
    readonly Label headline,detail;
    readonly Button primary,secondary;
    readonly NotifyIcon tray;
    readonly ToolStripMenuItem reload,clear,showGlass,homeGlass;
    Process child;
    bool closing=false,ready=false,hiddenOnce=false,allowExit=false;
    System.Windows.Forms.Timer watchdog;
    string lastError="";
    static string NodePath() {
      var candidates=new List<string>();
      foreach(string d in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
        Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86)})
        candidates.Add(Path.Combine(d,"nodejs","node.exe"));
      string root=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
      string runtime=Path.Combine(root,"Programs","OpenClawRuntime");
      if(Directory.Exists(runtime))
        foreach(string d in Directory.GetDirectories(runtime,"node-v*-win-x64").OrderByDescending(x=>x))
          candidates.Add(Path.Combine(d,"node.exe"));
      candidates.Add(Path.Combine(root,"Programs","nodejs","node.exe"));
      foreach(string entry in (Environment.GetEnvironmentVariable("PATH")??"").Split(';')){
        string d=entry.Trim().Trim('"');
        if(d.Length>3 && d[1]==':' && d[2]=='\\' && d.IndexOfAny(Path.GetInvalidPathChars())<0)
          candidates.Add(Path.Combine(d,"node.exe"));
      }
      foreach(string file in candidates.Distinct(StringComparer.OrdinalIgnoreCase))try{
        if(!File.Exists(file))continue;
        var info=FileVersionInfo.GetVersionInfo(file);
        if(info.FileMajorPart>=22 && (info.ProductName??"").IndexOf("Node.js",StringComparison.OrdinalIgnoreCase)>=0)
          return file;
      }catch{}
      return null;
    }
    static Font FontFor(float size, bool bold=false) {
      return new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);
    }
    Label TextRow(string value,int x,int y,int width,int height,float size,Color color,bool bold=false) {
      var l=new Label{Text=value,Location=new Point(x,y),Size=new Size(width,height),Font=FontFor(size,bold),
        ForeColor=color,BackColor=Color.Transparent,AutoEllipsis=true,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false};
      Controls.Add(l);return l;
    }
    CheckBox Choice(string value,int y) {
      var c=new CheckBox{Text=value,Location=new Point(29,y),Size=new Size(446,31),
        Font=FontFor(14),ForeColor=fg,BackColor=Color.Transparent,FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,UseVisualStyleBackColor=false};
      c.FlatAppearance.CheckedBackColor=teal;
      Controls.Add(c);return c;
    }
    Button ActionButton(string text,int x,int width,bool hot) {
      var b=new Button{Text=text,Location=new Point(x,345),Size=new Size(width,40),
        FlatStyle=FlatStyle.Flat,Font=FontFor(14,hot),BackColor=hot?teal:Color.FromArgb(37,56,78),
        ForeColor=hot?Color.FromArgb(12,42,50):fg,Cursor=Cursors.Hand};
      b.FlatAppearance.BorderSize=0;
      b.FlatAppearance.MouseOverBackColor=hot?Color.FromArgb(153,245,232):Color.FromArgb(48,70,96);
      Controls.Add(b);return b;
    }
    protected override void OnPaintBackground(PaintEventArgs e) {
      if(ClientSize.Width==0||ClientSize.Height==0)return;
      using(var bg=new LinearGradientBrush(ClientRectangle,Color.FromArgb(27,48,75),Color.FromArgb(12,22,38),72f))
        e.Graphics.FillRectangle(bg,ClientRectangle);
      float s=ClientSize.Width/510f;
      using(var pen=new Pen(Color.FromArgb(47,197,225,255),s)){
        e.Graphics.DrawLine(pen,29*s,125*s,480*s,125*s);
        e.Graphics.DrawLine(pen,29*s,253*s,480*s,253*s);
      }
    }
    readonly bool localTokens;
    internal Window(bool quick=false,bool both=false,bool refract=false,bool detached=false,bool useLocal=false) {
      localTokens=useLocal;
      Text="Codex 额度岛";
      AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
      FormBorderStyle=FormBorderStyle.FixedSingle;StartPosition=FormStartPosition.CenterScreen;
      MaximizeBox=false;ClientSize=new Size(510,413);DoubleBuffered=true;
      BackColor=Color.FromArgb(15,28,45);ForeColor=fg;
      Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
      TextRow("WALLPAPER CODEX ENGINE   /   本地试用",27,17,451,22,12,teal,true);
      TextRow("Codex 额度岛",25,42,455,43,27,fg,true);
      TextRow("默认在 WCE 三角按钮左侧显示 Token 数，点击查看剩余额度。",27,86,456,27,13,soft);
      floating=Choice("改用独立桌面悬浮窗   ·   可拖动，悬停展开",127);
      floating.Checked=detached;
      optics=Choice("彩边折射   ·   本机实时采样窗下画面，不保存、不上传",157);
      optics.Checked=refract;
      dual=Choice("同时读取已登录的 B 副号",187);
      dual.Checked=both;
      keep=Choice("在本机保留匿名额度历史，最多 7 天",217);
      headline=TextRow("准备就绪",27,259,456,27,15,fg,true);
      detail=TextRow("请先打开 Codex (Prism)。首次读取可能需要约 1 分钟。",27,287,457,41,13,soft);
      floating.CheckedChanged+=(s,e)=>{
        if(child==null)detail.Text=floating.Checked?
        "悬浮窗独立运行。首次读取可能需要约 1 分钟。":"请先打开 Codex (Prism) 主窗口。按 Alt + Shift + Q 展开额度。";
      };
      optics.CheckedChanged+=(s,e)=>{if(child==null)detail.Text=optics.Checked?
        "只采样可见玻璃窗口覆盖的区域，截图或录屏可能不包含该窗口。":"已关闭屏幕采样。首次读取可能需要约 1 分钟。";};
      primary=ActionButton("启动额度岛",325,155,true);
      secondary=ActionButton("退出",203,110,false);
      primary.Click+=(s,e)=>{if(child==null)Launch();else Hide();};
      secondary.Click+=(s,e)=>Stop();
      AcceptButton=primary;CancelButton=secondary;
      var menu=new ContextMenuStrip();
      showGlass=(ToolStripMenuItem)menu.Items.Add("显示 / 隐藏玻璃悬浮窗",null,(s,e)=>{
        if(glass!=null)glass.SetShown(!glass.IsVisible);
      });
      homeGlass=(ToolStripMenuItem)menu.Items.Add("悬浮窗回到屏幕右上方",null,(s,e)=>{if(glass!=null)glass.Home();});
      menu.Items.Add("查看状态",null,(s,e)=>Restore());
      reload=(ToolStripMenuItem)menu.Items.Add("刷新额度",null,(s,e)=>Send("refresh"));
      clear=(ToolStripMenuItem)menu.Items.Add("清空本机额度历史…",null,(s,e)=>{
        if(MessageBox.Show("同时清除主号、副号在本工具中的历史，包含之前保存的记录。继续吗？",
            Text,MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.OK)Send("clear");
      });
      menu.Items.Add(new ToolStripSeparator());
      menu.Items.Add("停止并退出",null,(s,e)=>Stop());
      tray=new NotifyIcon{Icon=Icon,Text=Text,ContextMenuStrip=menu,Visible=false};
      tray.DoubleClick+=(s,e)=>{if(floating.Checked&&glass!=null&&!glass.IsVisible)glass.SetShown(true);else Restore();};
      FormClosing+=(s,e)=>{if(!allowExit&&child!=null){e.Cancel=true;Stop();}};
      FormClosed+=(s,e)=>{tray.Visible=false;tray.Dispose();menu.Dispose();};
      Resize+=(s,e)=>{if(WindowState==FormWindowState.Minimized&&child!=null)Hide();};
      if(quick){
        ShowInTaskbar=false;Opacity=0;
        Shown+=(s,e)=>{Launch();Opacity=1;ShowInTaskbar=true;if(child==null)Restore();};
      }
    }
    void Restore(){if(!closing){Show();WindowState=FormWindowState.Normal;Activate();}}
    void Send(string message) {
      try{if(child!=null&&!child.HasExited){child.StandardInput.WriteLine(message);child.StandardInput.Flush();}}catch{}
    }
    void State(string title,string msg,bool warn=false) {
      headline.Text=title;headline.ForeColor=warn?honey:teal;detail.Text=msg;
      tray.Text="Codex 额度岛 · "+title;
    }
    void Ui(Action f){try{if(IsHandleCreated&&!IsDisposed)BeginInvoke(f);}catch(InvalidOperationException){}}
    string Profile(string s){
      switch(s){
        case "ok":return "已读取";case "reading":return "正在读取";case "login":return "请先登录";
        case "duplicate":return "与主号相同";case "unsupported":return "登录方式不支持";
        case "owner":return "正在核对";case "limited":return "稍后重试";case "missing":return "未配置";
        case "pending":return "等候窗口";case "timeout":return "读取超时";default:return "暂不可用";
      }
    }
    void Report(string line) {
      if(closing || child==null || string.IsNullOrEmpty(line))return;
      if(line.StartsWith("view|",StringComparison.Ordinal)){
        if(glass!=null)try{glass.Accept(line.Substring(5));}
          catch{State("显示数据异常","请重新启动额度岛。",true);}
        return;
      }
      string[] a=line.Split('|');
      if(a[0]=="anchor"&&a.Length==3&&glass!=null&&!floating.Checked){
        int x,y;
        if(int.TryParse(a[1],out x)&&int.TryParse(a[2],out y)&&x> -131072&&x<131072&&y> -131072&&y<131072)
          glass.PopupAt(x,y);
        return;
      }
      if(line=="dismiss"&&glass!=null&&!floating.Checked){glass.SetShown(false);return;}
      if(a[0]=="fatal"){lastError=a.Length>1?a[1]:"";return;}
      if(a[0]=="cleared"||a[0]=="clear-failed"){
        tray.ShowBalloonTip(3000,Text,a[0]=="cleared"?"额度历史已清空":"文件清除失败，请检查权限。",ToolTipIcon.Info);return;}
      if(a.Length!=6)return;
      ready=a[0]=="ready"||a[0]=="floating";
      reload.Enabled=ready;clear.Enabled=true;
      string accounts="主号"+Profile(a[2])+(a[3]=="none"?"":"  ·  副号"+Profile(a[3]));
      string tip=a[5]!="-"?"历史文件异常，请查看岛内说明。":a[4]=="kept"?"历史保留 7 天。":"历史仅在内存中。";
      switch(a[0]){
        case "floating":
          State("桌面悬浮窗运行中",accounts+"。"+tip,a[2]!="ok"&&a[2]!="reading");break;
        case "ready":
          State("已连接 "+a[1]+" 个 Codex 窗口",accounts+"。"+tip,a[2]!="ok"&&a[2]!="reading");break;
        case "no-port":
          State("等候 Codex (Prism)","请使用现有 Codex (Prism) 快捷方式打开主号。工具会自动重试。",true);break;
        case "occupied":
          State("已有额度岛正在运行","请先退出另一份试用版。工具会在原实例释放后重试。",true);break;
        case "unverified":
          State("未确认窗口归属","当前没有可核实的官方窗口，已暂停连接。",true);break;
        case "waiting":
          State("等候 WCE 主窗口","请确认 Wallpaper Codex Engine 已运行，并打开一个聊天窗口。",true);break;
        default:
          State("正在重新连接","尚未找到可用的 WCE 窗口。无需重新启动本工具。",true);break;
      }
      if(ready && a[2]=="ok"&&!hiddenOnce && (a[3]=="none"||a[3]=="ok")){
        hiddenOnce=true;Hide();
        if(glass==null)tray.ShowBalloonTip(2800,Text,"已连接。移到 Codex 顶部查看额度，右键托盘图标可退出。",ToolTipIcon.Info);
      }
    }
    void Launch(){
      string exe=NodePath();
      if(exe==null){State("未找到 Node.js 22 或更高版本","可查看试用说明中的运行环境要求。",true);return;}
      var file=Path.Combine(folder,"app","bin","quota-island.mjs");
      if(!File.Exists(file)){State("未找到配套文件","请完整解压后再启动。",true);return;}
      var info=new ProcessStartInfo{
        FileName=exe,Arguments="\""+file+"\" start --tray"+(floating.Checked?" --floating":" --button")+(dual.Checked?" --dual":"")+(keep.Checked?" --keep":"")+(localTokens?" --local":""),
        WorkingDirectory=folder,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,
        RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
      };
      foreach(string key in new[]{"NODE_OPTIONS","NODE_PATH","NODE_EXTRA_CA_CERTS","NODE_DEBUG","NODE_COMPILE_CACHE",
          "CODEX_HOME","OPENAI_API_KEY","CODEX_API_KEY","CODEX_THREAD_ID"})info.EnvironmentVariables.Remove(key);
      var p=new Process{StartInfo=info,EnableRaisingEvents=true};
      p.OutputDataReceived+=(s,e)=>{var line=e.Data;if(line!=null)Ui(()=>{if(child==p)Report(line);});};
      p.ErrorDataReceived+=(s,e)=>{}; // Never persist command output.
      p.Exited+=(s,e)=>Ui(()=>{if(child==p)Ended(p);});
      lastError="";child=p;
      try{
        p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();
        dual.Enabled=keep.Enabled=floating.Enabled=optics.Enabled=false;
        showGlass.Visible=homeGlass.Visible=floating.Checked;
        tray.Visible=true;reload.Enabled=false;clear.Enabled=false;
        primary.Text="收至托盘";secondary.Text="停止并退出";
        glass=new GlassWindow(dual.Checked,Send,Stop,optics.Checked,()=>{
          tray.ShowBalloonTip(3800,Text,"实时折射不可用，已关闭背景采样。",ToolTipIcon.Info);
        },!floating.Checked,localTokens);
        System.Windows.Forms.Integration.ElementHost.EnableModelessKeyboardInterop(glass);
        if(floating.Checked){
          glass.Show();
          State("正在读取额度…","独立玻璃悬浮窗已打开，首次读取可能需要约 1 分钟。");
        }else State("正在连接…","请点击 WCE 按钮左侧的 Tokens 查看额度。");
        hiddenOnce=true;Hide();
      }catch{
        if(glass!=null){glass.Shutdown();glass=null;}
        Send("stop");
        child=null;p.Dispose();tray.Visible=false;
        dual.Enabled=keep.Enabled=floating.Enabled=optics.Enabled=true;
        primary.Text="重新启动";secondary.Text="退出";
        State("启动失败","请检查 Node.js 和试用包是否完整。",true);
      }
    }
    void Ended(Process p) {
      if(glass!=null){glass.Shutdown();glass=null;}
      child=null;p.Dispose();tray.Visible=false;
      if(closing){allowExit=true;Close();return;}
      primary.Text="重新启动";secondary.Text="退出";dual.Enabled=keep.Enabled=floating.Enabled=optics.Enabled=true;hiddenOnce=false;
      State("尚未连接",lastError=="runtime"?"需要 Node.js 22 或更高版本。":"请确认已安装官方 Windows 版 Codex，且能运行现有 WCE。",true);
      Restore();
    }
    void Stop(){
      if(closing)return;
      closing=true;
      if(glass!=null){glass.Shutdown();glass=null;}
      if(child==null){allowExit=true;Close();return;}
      primary.Enabled=secondary.Enabled=false;
      State("正在退出…","移除额度岛，恢复原任务提示。");
      Send("stop");
      watchdog=new System.Windows.Forms.Timer{Interval=11000};
      watchdog.Tick+=(s,e)=>{
        watchdog.Stop();
        try{if(child!=null&&!child.HasExited)child.Kill();}catch{}
        allowExit=true;Close();
      };
      watchdog.Start();
    }
#if QUOTA_TEST
    internal void RenderTest(string file) {
      StartPosition=FormStartPosition.Manual;Location=new Point(-31000,-31000);ShowInTaskbar=false;Opacity=0;
      Show();Application.DoEvents();
      using(var image=new Bitmap(Width,Height)){DrawToBitmap(image,new Rectangle(0,0,Width,Height));image.Save(file,System.Drawing.Imaging.ImageFormat.Png);}
      Hide();
      Console.WriteLine("runtime="+(NodePath()!=null)+"; dual="+dual.Checked+"; keep="+keep.Checked);
    }
#endif
    [STAThread] static void Main(string[] args) {
      Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
#if QUOTA_TEST
      using(var test=new Window()){test.RenderTest(args[0]);}return;
#else
      bool owner;
      using(var mutex=new Mutex(true,@"Local\WCEQuotaIsland-Qyin-v1",out owner)){
        if(!owner){MessageBox.Show("额度岛已在运行，请从托盘查看状态或退出。","Codex 额度岛");return;}
        bool quick=args.Contains("--floating")||args.Contains("--button");
        Application.Run(new Window(quick,quick&&args.Contains("--dual"),quick&&args.Contains("--lens"),args.Contains("--floating"),quick&&args.Contains("--local")));GC.KeepAlive(mutex);
      }
#endif
    }
  }
}
