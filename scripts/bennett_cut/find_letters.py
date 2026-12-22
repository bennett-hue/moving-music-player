#!/usr/bin/env python3
"""Step 1 of the "Bennett Cut" font: finds each cut letter in four of Bennett's papercuts and numbers it.

Put these in src/ beside this script, and run it from this folder:
  poet-farmer.jpg, bowling-for-baby.jpg, birth-day.jpg   from http://www.duckbackfarm.com/art, at ?format=1500w
  mountain-mover.jpg                                     theme/assets/images/mm/album-mountain-mover-large.jpg
It writes one .npy a picture for build_font.py, and v_<picture>.png, which shows the number on every letter.
Needs numpy, opencv-python-headless.
"""
import cv2,numpy as np,json
def L(p): return cv2.imread(p,0)
g19=L('src/poet-farmer.jpg');g26=L('src/bowling-for-baby.jpg');g14=L('src/birth-day.jpg');mv=L('src/mountain-mover.jpg')
S={'poetT':(g19[0:290,120:1160],6),'poetB':(g19[1000:1225,120:1200],6),'bowl':(g26[90:760,60:1420],3),'jan':(g14[310:560,830:1050],6),'mtn':(mv[20:345,0:700],5)}
rng=np.random.RandomState(3)
for n,(im,z) in S.items():
    im=cv2.GaussianBlur(cv2.resize(im,None,fx=z,fy=z,interpolation=cv2.INTER_CUBIC),(0,0),z*.45)
    lo,hi=np.percentile(im,5),np.percentile(im,97); b=(im>(lo+hi)/2).astype(np.uint8)
    k,lab,st,_=cv2.connectedComponentsWithStats(b,connectivity=4)
    vis=cv2.cvtColor(b*200,cv2.COLOR_GRAY2BGR); H,W=b.shape
    for i in range(1,k):
        x,y,w,h,a=st[i]
        if a<z*z*25 or x<=0 or y<=0 or x+w>=W or y+h>=H: continue
        if h>H*.75 : continue
        vis[lab==i]=rng.randint(90,255,3); cv2.putText(vis,str(i),(x,y+h+int(z*7)),0,z*.32,(0,0,255),z//2+1)
    np.save(n+'.npy',lab.astype(np.int32)); cv2.imwrite('v_'+n+'.png',cv2.resize(vis,None,fx=1800/W if W>1800 else 1,fy=1800/W if W>1800 else 1,interpolation=cv2.INTER_AREA)); print(n,W,H)
