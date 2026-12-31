"""Zoomed crops of the picture with a pixel grid, for reading marks."""
import os,sys; H=os.path.dirname(os.path.abspath(__file__))+'/'; REF=H+'../../../work/reference/'; OUT=os.environ.get('FIT_OUT',H+'../../../work/fit/'); os.makedirs(OUT,exist_ok=True); sys.path[:0]=[H,H+'..']
import sys; from PIL import Image, ImageDraw, ImageFont
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13)
def crop(name,x0,y0,x1,y1,k,step,pts=None):
    im=Image.open(REF+'rob-unreal-face.png').convert('RGB').crop((x0,y0,x1,y1)).resize(((x1-x0)*k,(y1-y0)*k),Image.BICUBIC)
    a=im.point(lambda v:int(255*(v/255)**.75)); d=ImageDraw.Draw(a,'RGBA')
    for x in range((x0+step-1)//step*step,x1,step): d.line([((x-x0)*k,0),((x-x0)*k,a.height)],fill=(0,255,255,70)); d.text(((x-x0)*k+2,1),str(x),fill=(255,255,0),font=F)
    for y in range((y0+step-1)//step*step,y1,step): d.line([(0,(y-y0)*k),(a.width,(y-y0)*k)],fill=(0,255,255,70)); d.text((1,(y-y0)*k+1),str(y),fill=(255,255,0),font=F)
    for i,(x,y) in enumerate(pts or []): X,Y=(x-x0)*k,(y-y0)*k; d.ellipse([X-3,Y-3,X+3,Y+3],outline=(0,255,0),fill=(0,255,0,120))
    a.save(OUT+name+'.png')
if __name__=='__main__':
    crop('eL',190,70,440,250,6,20); crop('eR',575,70,825,250,6,20); crop('nose',390,180,620,470,4,20); crop('mouth',360,480,650,790,4,20); crop('out',110,0,880,800,2,50)
