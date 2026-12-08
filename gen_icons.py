# Generates the PNG icons at deploy time (GitHub Actions). Needs Pillow.
from PIL import Image, ImageDraw
import math
def mk(n):
    im=Image.new("RGB",(n,n),(7,8,12)); d=ImageDraw.Draw(im); c=n/2; r=n*0.30
    d.ellipse([c-r*1.35,c-r*1.35,c+r*1.35,c+r*1.35],outline=(212,160,60),width=max(2,n//48))
    pts=[]
    for i in range(8):
        a=math.pi/4*i-math.pi/2; rr=r*1.05 if i%2==0 else r*0.30
        pts.append((c+rr*math.cos(a),c+rr*math.sin(a)))
    d.polygon(pts,fill=(232,178,72)); return im
for n,name in [(180,"apple-touch-icon.png"),(192,"icon-192.png"),(512,"icon-512.png")]: mk(n).save(name)
