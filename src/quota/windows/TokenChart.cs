// WCE · GPL-3.0-only · Official daily and weekly token activity. No disk storage.
using System;
using System.Linq;
using System.Globalization;
using System.Windows;
using System.Windows.Media;

namespace WceQuota {
  internal sealed class UsagePoint {
    public string date {get;set;}
    public long? value {get;set;}
    public int days {get;set;}
    public bool future {get;set;}
  }
  internal sealed class UsageChart {
    public bool weekly {get;set;}
    public int offset {get;set;}
    public bool older {get;set;}
    public bool newer {get;set;}
    public string from {get;set;}
    public string to {get;set;}
    public long? total {get;set;}
    public int count {get;set;}
    public UsagePoint[] points {get;set;}
  }

  internal sealed partial class GlassWindow {
    readonly int[] weekOffset=new int[2];
    bool tokens,weekly,localTokens,localAllowed,choosingSource;
    void ChooseSource(bool local){
      if(localTokens==local)return;
      if(local&&!localAllowed){
        locked=true;
        choosingSource=true;
        try{
          if(MessageBox.Show(this,"仅在本机扫描已启用配置目录的会话和归档日志，提取 Token 用量记录。按本机日期汇总，不保存对话或上传日志。是否继续？",
            "本机 Token 统计",MessageBoxButton.OKCancel,MessageBoxImage.Information,MessageBoxResult.Cancel)!=MessageBoxResult.OK)return;
        }finally{choosingSource=false;}
        localAllowed=true;
      }
      localTokens=local;weekOffset[0]=weekOffset[1]=0;inspect=-1;locked=true;
      send(local?"source local":"source official");
      MetricRequest();Repaint();
    }
    void MetricTabs(){
      RectFill(B(light?"14152B40":"2D0B1322"),32,11,173,32,16);
      RectFill(B(light?"C9FFFFFF":"39FFFFFF"),tokens?106:34,13,tokens?97:72,28,14);
      Text("剩余额度",70,27,12.6,tokens?Soft:Ink,!tokens,1);
      Text("Token 使用量",154,27,12.6,tokens?Ink:Soft,tokens,1);
    }
    void MetricRequest(){
      send("metric "+(tokens?(weekly?"weekly":"daily"):"quota")+" "+weekOffset[slot]);
    }
    void SelectMetric(bool useTokens){
      if(tokens==useTokens)return;
      tokens=useTokens;locked=true;inspect=-1;
      ControlsForState();View();Repaint();
    }
    void ShiftWeek(int step){
      var u=Current==null?null:Current.usage;
      if(step!=0&&(u==null||u.weekly!=weekly||u.offset!=weekOffset[slot]||
        (step>0&&!u.older)||(step<0&&!u.newer)))return;
      weekOffset[slot]=step==0?0:Math.Max(0,weekOffset[slot]+step*(weekly?8:1));
      inspect=-1;locked=true;MetricRequest();Repaint();
    }
    void UsageControls(){
      ActionAt("official","官方账号日统计",235,132,57,25,()=>ChooseSource(false));
      ActionAt("machine","读取本机配置目录的 Token 用量记录",292,132,59,25,()=>ChooseSource(true));
      ActionAt("older",weekly?"前八周":"上一周",15,98,31,30,()=>ShiftWeek(1));
      ActionAt("newer",weekly?"后八周":"下一周",203,98,31,30,()=>ShiftWeek(-1));
      ActionAt("today","回到本周",240,98,46,30,()=>ShiftWeek(0));
      ActionAt("span",weekly?"查看周一至周日":"查看八周趋势",288,98,67,30,()=>{
        weekly=!weekly;locked=true;inspect=-1;ControlsForState();MetricRequest();Repaint();
      });
    }
    static string ShortNumber(double v){
      var fmt=CultureInfo.InvariantCulture;
      if(v>=1e12)return (v/1e12).ToString("0.##",fmt)+"T";
      if(v>=1e9)return (v/1e9).ToString("0.##",fmt)+"B";
      if(v>=1e6)return (v/1e6).ToString("0.##",fmt)+"M";
      if(v>=1e3)return (v/1e3).ToString("0.##",fmt)+"K";
      return v.ToString("0.#",fmt);
    }
    static string DayLabel(string isoDate,bool year=false){
      DateTime d;
      return DateTime.TryParseExact(isoDate,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out d)?
        d.ToString(year?"yyyy/M/d":"M/d",CultureInfo.InvariantCulture):"—";
    }
    void DrawUsage(ProfileView profile){
      UsageChart u=profile==null?null:profile.usage;
      if(frame==null||frame.local!=localTokens||frame.slot!=slot||u==null||u.weekly!=weekly||u.offset!=weekOffset[slot])u=null;
      bool ok=u!=null&&u.points!=null&&u.points.Length==(weekly?8:7);
      Brush dim=B(light?"70243342":"76FFFFFF");
      string range=ok?DayLabel(u.from,true)+" – "+DayLabel(u.to,u.from.Substring(0,4)!=u.to.Substring(0,4)):
        weekly?"八周趋势":"周一至周日";
      string[] ids={"older","newer","today","span"};
      foreach(string id in ids){
        var b=buttons[id];
        if(Hot(id))RectFill(B("26FFFFFF"),System.Windows.Controls.Canvas.GetLeft(b),99,b.Width,28,14);
      }
      Glyph("M12 4 L6 10 L12 16",30,113,ok&&u.older?Ink:dim,.9);
      Text(range,124,113,12.3,Ink,true,1,158);
      Glyph("M8 4 L14 10 L8 16",219,113,ok&&u.newer?Ink:dim,.9);
      Text("本周",263,113,12,ok&&u.newer?Accent(slot):Muted,true,1);
      RectFill(B(light?"190C2636":"23FFFFFF"),291,100,61,26,13);
      Text(weekly?"按天看":"周趋势",321.5,113,12,Ink,true,1);
      RectFill(B(light?"17112A40":"260A1425"),235,132,116,25,12.5);
      RectFill(B(light?"C9FFFFFF":"39FFFFFF"),localTokens?292:237,134,57,21,10.5);
      Text("官方",265,144.5,11.5,localTokens?Soft:Ink,!localTokens,1);
      Text("本机",321,144.5,11.5,localTokens?Ink:Soft,localTokens,1);
      if(!ok||u.count==0){
        string msg=!ok?"正在读取 Token 用量…":"这段时间没有用量记录";
        if(localTokens){
          if(profile!=null&&profile.usageIssue=="read")msg="本机统计读取失败，请稍后刷新";
        }else if(profile!=null){
          if(profile.usageIssue=="unsupported")msg="当前版本未提供 Token 日统计";
          if(profile.usageIssue=="offline"||profile.usageIssue=="timeout")msg="官方日统计暂不可用，稍后自动更新";
          if(!String.IsNullOrEmpty(profile.error))msg=Problem(profile);
        }
        Text(msg,186,218,14,Ink,true,1,330);
        Text(localTokens?"仅统计本机该配置目录的用量记录":"可切换至本机统计，缺失的日期不计为零",
          186,246,12,Soft,false,1,330);return;
      }
      var rows=u.points;
      string period=weekly?"八周合计":u.newer?"当周合计":"本周合计";
      string label=localTokens?(profile.usageIssue=="partial"?"部分记录":profile.usageIssue=="scanning"?"更新中":"本机"):
        String.IsNullOrEmpty(profile.usageIssue)?"官方":"上次统计";
      Text(period+"   ·   "+label+"  "+u.count+"/"+(weekly?56:7)+" 天",21,144,12,Soft,true,0,211);
      Text(u.total.HasValue?ShortNumber(u.total.Value):"—",20,171,27,Ink,true,0,165);
      Text(u.total.HasValue?u.total.Value.ToString("N0",CultureInfo.InvariantCulture)+" Tokens":"—",350,173,12.5,Ink,true,2,172);
      const double x=57,top=200,width=279,height=100;
      double peak=rows.Max(n=>(double)(n.value??0));
      double power=Math.Pow(10,Math.Floor(Math.Log10(Math.Max(peak,1))));
      double ceiling=Math.Max(2,Math.Ceiling(peak/power*2)*power/2);
      Func<int,double> X=i=>x+width*i/(rows.Length-1);
      Func<int,double> Y=i=>top+height*(1-(rows[i].value??0)/ceiling);
      for(int j=0;j<=2;j++){
        double yy=top+height*j/2;
        Text(ShortNumber(ceiling*(1-j*.5)),49,yy,10.5,Muted,false,2,43);
        for(int k=0;k<width;k+=6)LineTo(x+k,yy,x+k+2,yy,Line,.85);
      }
      int selected=inspect<0?Array.FindLastIndex(rows,p=>p.value.HasValue):(int)Math.Round(inspect*(rows.Length-1));
      if(selected<0)selected=0;
      var color=Accent(slot);
      var rgb=((SolidColorBrush)color).Color.ToString().Substring(3);
      for(int start=0;start<rows.Length;){
        if(!rows[start].value.HasValue){start++;continue;}
        int end=start+1;
        while(end<rows.Length&&rows[end].value.HasValue)end++;
        if(end-start>=2){
          var shape=new StreamGeometry();
          using(var ctx=shape.Open()){
            ctx.BeginFigure(new Point(X(start),Y(start)),true,false);
            for(int j=start+1;j<end;j++)ctx.LineTo(new Point(X(j),Y(j)),true,false);
            ctx.LineTo(new Point(X(end-1),top+height),false,false);
            ctx.LineTo(new Point(X(start),top+height),false,false);
          }
          dc.DrawGeometry(Gradient("52"+rgb,"02"+rgb,90),Stroke(color,2.2),shape);
        }
        start=end;
      }
      if(inspect>=0)LineTo(X(selected),top-1,X(selected),top+height,Muted,.85);
      string[] labels={"一","二","三","四","五","六","日"};
      for(int i=0;i<rows.Length;i++){
        var row=rows[i];var value=row.value;
        if(value.HasValue){
          if(i==selected){dc.PushOpacity(.27);Dot(X(i),Y(i),7,color);dc.Pop();}
          Dot(X(i),Y(i),i==selected?3.8:2.8,color);
        }
        var tone=i==selected?color:row.future?dim:Muted;
        Text(weekly?DayLabel(row.date):"周"+labels[i],X(i),317,weekly?10:11,tone,i==selected,1,weekly?38:40);
        Text(weekly?(row.days>0?row.days+"/7":"—"):DayLabel(row.date),X(i),332,10.3,tone,false,1,38);
      }
      LineTo(21,346,351,346,Line);
      var chosen=rows[selected];
      string amount=chosen.value.HasValue?chosen.value.Value.ToString("N0",CultureInfo.InvariantCulture)+" Tokens":
        chosen.future?"尚未到达":"未上报";
      string date=DayLabel(chosen.date, true)+(weekly?" 起 · "+chosen.days+" 天":"");
      Dot(24,365,2.8,color);
      Text(date+"    "+amount,35,365,11.7,Soft,true,0,315);
    }
  }
}
