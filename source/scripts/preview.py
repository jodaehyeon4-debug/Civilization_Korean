import json, math, sys
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import RegularPolygon
d=json.load(open(sys.argv[1])); D=d['meta']['hexKm']; rh=D*math.sqrt(3)/2
cols=['#1d3b5c','#3f6f94','#c9c47a','#9bb36a','#5f8a4a','#3d5a35']
fig,ax=plt.subplots(figsize=(10,11),dpi=90)
import random
random.seed(1); uc={u['id']:(random.random(),random.random(),random.random()) for u in d['units']}
mode=sys.argv[3]
for c,r,t,u,coast,e in d['cells']:
    x=c*D+(D/2 if r%2 else 0); y=-r*rh
    col=cols[t] if mode=='t' or u<0 else uc[u]
    ax.add_patch(RegularPolygon((x,y),6,radius=D/math.sqrt(3),facecolor=col,edgecolor='none'))
for u in d['units']:
    c,r=u['seat']; x=c*D+(D/2 if r%2 else 0); y=-r*rh
    ax.plot(x,y,'k.',ms=2)
ax.set_xlim(0,d['meta']['ncol']*D); ax.set_ylim(-d['meta']['nrow']*rh,0); ax.set_aspect('equal'); ax.axis('off')
plt.savefig(sys.argv[2],bbox_inches='tight')
