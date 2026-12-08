import json,re,collections
import p1,p2,p3,p4,p5,p6,p7,p8
ORDER="24-광주 35-고창군 35-군산시 35-김제시 35-남원시 35-무주군 35-부안군 35-순창군 35-완주군 35-익산시 35-임실군 35-장수군 35-전주시 35-정읍시 35-진안군 36-강진군 36-고흥군 36-곡성군 36-광양시 36-구례군 36-나주시 36-담양군 36-목포시 36-무안군 36-보성군 36-순천시 36-신안군 36-여수시 36-영광군 36-영암군 36-완도군 36-장성군 36-장흥군 36-진도군 36-함평군 36-해남군 36-화순군".split()
allr={}
for m in (p1,p2,p3,p4,p5,p6,p7,p8):
    for r in m.RECS:
        assert r["key"] not in allr,r["key"]; allr[r["key"]]=r
assert set(allr)==set(ORDER),(set(ORDER)-set(allr),set(allr)-set(ORDER))
ADD={"24-광주":" 영산강이 도시 곁을 흘러요.","35-무주군":" 산이 높아 여름에도 시원해요.","35-부안군":" 바다와 산이 가까워 찾는 사람도 많아요.","35-순창군":" 큰 도시와 떨어진 조용한 산골이에요.","35-임실군":" 목장과 체험 마을이 많아요.","35-장수군":" 겨울에는 꽤 추워요.","35-진안군":" 섬진강이 이곳에서 시작돼요.","36-고흥군":" 남쪽 바다라 겨울도 따뜻해요.","36-곡성군":" 산과 강이 어우러진 조용한 고을이에요.","36-무안군":" 서해 갯벌이 넓게 펼쳐져요.","36-장성군":" 호수도 있어 쉬기 좋아요.","36-함평군":" 서쪽 바닷가에는 갯벌도 있어요.","36-해남군":" 바다 경치도 아름다워요."}
NICK={"36-무안군":"양파와 연꽃, 갯벌의 고을","36-신안군":"천 개 넘는 섬과 소금의 고장"}
for k,v in ADD.items(): allr[k]["story"]+=v
for k,v in NICK.items(): allr[k]["nickname"]=v
out=[]; cnt=collections.Counter()
for i,k in enumerate(ORDER):
    r=allr[k]; qs=[]
    for j,t in enumerate(r["quiz"]):
        if isinstance(t,dict): qs.append(t); continue
        ty,q,c,w1,w2,ex=t; a=(i+j)%3
        ch=[w1,w2]; ch.insert(a,c)
        qs.append({"type":ty,"q":q,"choices":ch,"answer":a,"explain":ex}); cnt[a]+=1
    r["quiz"]=qs; out.append(r)
json.dump(out,open("../data/bundles/D.json","w",encoding="utf-8"),ensure_ascii=False,indent=2)
print(len(out),dict(cnt))
# validate
bad=re.compile(r"[!…]|[\U0001F000-\U0001FFFF☀-➿]")
def L(s,mx,w,mn=0):
    if not(mn<=len(s)<=mx): print("LEN",w,len(s),s)
for r in out:
    k=r["key"]; L(r["nickname"],16,k+" nick"); L(r["story"],160,k+" story",80)
    if r["whyHere"]: L(r["whyHere"],60,k+" why")
    if r["festival"]: L(r["festival"],16,k+" fest")
    for s in r["sights"]: L(s["name"],14,k+" sight")
    for h in r["heritage"]: L(h["name"],20,k+" her")
    assert 2<=len(r["sights"])<=3 and len(r["goods"])<=3 and len(r["quiz"])==3
    assert len({q["type"] for q in r["quiz"]})==3,k
    for q in r["quiz"]:
        L(q["q"],40,k+" q"); L(q["explain"],50,k+" ex")
        assert len(set(q["choices"]))==3
        for c in q["choices"]: L(c,14,k+" ch")
    t=json.dumps(r,ensure_ascii=False)
    if bad.search(t): print("BAD char",k)
    if '"' in r["story"]: print("quote",k)
