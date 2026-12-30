// WCE · GPL-3.0-only · Optical rim for a transparent layered window.
// The texture is generated only from capsule geometry and the direction of
// light. No screen pixels, window contents or wallpaper images are inputs.
using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace WceQuota {
  internal sealed class ClearRim {
    BitmapSource image;
    int lastWidth,lastHeight;
    double lastRadius,lastScale;
    static double Band(double d,double center,double spread){
      double t=(d-center)/spread;
      return Math.Exp(-t*t);
    }
    public BitmapSource Texture(double width,double height,double radius,double dpi){
      double scale=Math.Max(2,dpi);
      int w=(int)Math.Round(width*scale),h=(int)Math.Round(height*scale);
      if(image!=null&&lastWidth==w&&lastHeight==h&&lastRadius==radius&&lastScale==scale)return image;
      lastWidth=w;lastHeight=h;lastRadius=radius;lastScale=scale;
      byte[] pixels=new byte[w*h*4];
      double halfW=width*.5,halfH=height*.5;
      for(int j=0;j<h;j++){
        double y=(j+.5)/scale-halfH;
        double v=Math.Max(0,Math.Abs(y)-halfH+radius)*Math.Sign(y);
        for(int i=0;i<w;i++){
          double x=(i+.5)/scale-halfW;
          if(Math.Abs(x)<halfW-12&&Math.Abs(y)<halfH-12)continue;
          double u=Math.Max(0,Math.Abs(x)-halfW+radius)*Math.Sign(x);
          double distance=Math.Sqrt(u*u+v*v);
          double d=radius-distance;
          if(d<0||d>12||distance==0)continue;
          double nx=u/distance,ny=v/distance;
          // Two narrow, opposing reflections on the curved bevel. The
          // alternating bright/dark bands remain visible on both paper and ink.
          double key=nx*(-.66)+ny*(-.75);
          double focus=Math.Pow(Math.Abs(key),5);
          double roll=Math.Sin(x*.021+y*.014);
          double light=.34+.5*focus+.13*roll*(ny-nx);
          double spec=Band(d,.93+.19*key,.49+.19*focus)*(.38+.73*light);
          double shade=Band(d,2.08,.88)*(.145+.14*(1-focus));
          double bounce=Band(d,3.8-.72*key,1.35)*(.035+.21*focus);
          double outer=Band(d,.18,.38)*.34;
          double soft=Band(d,6.5,3.5)*(.032+.033*focus);
          double white=Math.Min(1,spec+bounce+soft);
          double alpha=white+(1-white)*Math.Min(.9,shade+outer);
          int index=(j*w+i)*4;
          pixels[index]=(byte)Math.Min(255,white*255+(.055*(alpha-white))*255);
          pixels[index+1]=(byte)Math.Min(255,white*254+(.04*(alpha-white))*255);
          pixels[index+2]=(byte)Math.Min(255,white*252+(.03*(alpha-white))*255);
          pixels[index+3]=(byte)Math.Round(alpha*255);
        }
      }
      image=BitmapSource.Create(w,h,96*scale,96*scale,PixelFormats.Pbgra32,null,pixels,w*4);
      image.Freeze();return image;
    }
  }
}
