"""Browsertest „Rückgängig“ und Workout-Wechsel (Push/Pull). Aufruf: python3 tools/browser/test_undo.py <ordner>"""
import re, json, sys, os, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
root=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','..')); shots=sys.argv[1] if len(sys.argv)>1 else '/tmp/undo'; os.makedirs(shots,exist_ok=True)
mock=open(os.path.join(root,'tools/browser/firebase-mock.js')).read()
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=socketserver.TCPServer(('127.0.0.1',0),functools.partial(Q,directory=root)); port=srv.server_address[1]
threading.Thread(target=srv.serve_forever,daemon=True).start()
fails=0
def ck(n,c,x=''):
    global fails
    print(('ok     ' if c else 'FEHLER ')+n+(' '+str(x) if x!='' else ''),flush=True)
    if not c: fails+=1
DAY=86400000; T0=1789142400000   # 11.09.2026
def S(i,d,k,n,w): return {'i':i,'d':d,'t':T0+k*DAY,'m':50,'x':7,'n':'','p':'Pull','e':[{'n':'Klimmzüge','s':[{'w':0,'r':8}]},{'n':n,'s':[{'w':w,'r':10},{'w':w,'r':9}]}]}
sess=[S('a','2026-10-20',39,'Incline Curls',12),S('b','2026-10-24',43,'Hammer Curls',16)]
SEED={'users/u1/training/gym_2026':{'list':sess},'users/u1/training/settings':{'workouts':[{'id':'wp','name':'Pull','ex':['Klimmzüge','Incline Curls'],'alt':{'Incline Curls':['Hammer Curls']}},{'id':'wr','name':'Push','ex':['Dips']}]}}
def run(p,w,h,tag,theme=None):
    t=f'[{tag}{"/"+theme if theme else ""}] '
    b=p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    ctx=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=w<500)
    ctx.add_init_script('window.__seed=%s;'%json.dumps(SEED)+("localStorage.setItem('lb_ui',JSON.stringify({theme:'%s'}));"%theme if theme else ''))
    for n,body in(('app',mock),('auth',''),('firestore','')):
        ctx.route(re.compile(r'gstatic\.com/firebasejs/.*/firebase-%s-compat\.js'%n),lambda r,_q=None,body=body:r.fulfill(body=body,content_type='application/javascript'))
    ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort())
    def worker(r):
        hd={'access-control-allow-origin':'*','content-type':'application/json'}
        if r.request.method=='OPTIONS': return r.fulfill(status=204,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'})
        if '/data' in r.request.url: return r.fulfill(headers=hd,body='{"days":{}}')
        if '/strava/status' in r.request.url: return r.fulfill(headers=hd,body='{"configured":false}')
        return r.fulfill(headers=hd,body='{}')
    ctx.route(re.compile(r'workers\.dev'),worker)
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'ERR_FAILED' not in m.text else None)
    pg.on('dialog',lambda d:d.accept())
    pg.clock.set_fixed_time('2026-10-28T18:00:00+01:00')
    pg.goto(f'http://127.0.0.1:{port}/training.html'); pg.wait_for_function('window.__trainingReady===true',timeout=20000); pg.wait_for_timeout(600)
    st=lambda k: pg.evaluate('window.__store[%s]'%json.dumps(k))
    G='users/u1/training/gym_2026'
    plans=lambda: [x['p'] for x in st(G)['list']]
    ck(t+'Ohne Änderung kein Knopf',pg.locator('#lbUndo').count()==0)
    pg.tap('#gymBox [data-a=wst][data-id=wp]'); pg.wait_for_timeout(200)
    pg.tap('#gymBox [data-a=wswitch][data-id=wr]'); pg.wait_for_timeout(300)
    n=pg.eval_on_selector_all('#gymBox .gx .gxh>b',"x=>x.map(e=>e.textContent)")
    ck(t+'Neuer Entwurf: Wechsel auf Push lädt Push-Übungen',n==['Dips'],n)
    pg.tap('#gymBox [data-a=wswitch][data-id=wp]'); pg.wait_for_timeout(300)
    pg.tap('#gSave'); pg.wait_for_timeout(900)
    ck(t+'Pull gespeichert',plans()==['Pull','Pull','Pull'],plans())
    ck(t+'Knopf erscheint',pg.locator('#lbUndoGo').count()==1)
    ck(t+'Knopf groß genug',pg.locator('#lbUndoGo').bounding_box()['height']>=44)
    pg.screenshot(path=f'{shots}/undo_{tag}{"_"+theme if theme else ""}.png')
    pg.tap('#gymBox [data-a=editS]'); pg.wait_for_timeout(300)
    pg.tap('#gymBox [data-a=wswitch][data-id=wr]'); pg.wait_for_timeout(200)
    pg.tap('#gSave'); pg.wait_for_timeout(900)
    ck(t+'Gespeicherte Einheit auf Push umbenannt',plans()==['Pull','Pull','Push'],plans())
    with pg.expect_navigation(): pg.tap('#lbUndoGo')
    pg.wait_for_function('window.__trainingReady===true'); pg.wait_for_timeout(600)
    ck(t+'Rückgängig: wieder Pull',plans()==['Pull','Pull','Pull'],plans())
    with pg.expect_navigation(): pg.tap('#lbUndoGo')
    pg.wait_for_function('window.__trainingReady===true'); pg.wait_for_timeout(600)
    ck(t+'Nochmal: Einheit ganz weg',plans()==['Pull','Pull'],plans())
    ck(t+'Logbuch-Eintrag auch weg',not any(a['i'].startswith('g') and a['i'] not in ('ga','gb') for a in (st('users/u1/training/acts_2026') or {'list':[]})['list']),st('users/u1/training/acts_2026'))
    A='users/u1/training/acts_2026'
    pg.evaluate("""()=>{const s=window.__store;s['users/u1/training/acts_2026']=s['users/u1/training/acts_2026']||{list:[]};s['users/u1/training/acts_2026'].list.push({i:'wx1',t:Date.parse('2026-10-27T17:00:00+01:00'),r:'weightlifting',n:'',s:3600,o:'Kraft',f:'Pull',ok:true});localStorage.setItem('__mockstore',JSON.stringify(s))}""")
    pg.reload(); pg.wait_for_function('window.__trainingReady===true'); pg.wait_for_timeout(600)
    wx=lambda: [a for a in st(A)['list'] if a['i']=='wx1']
    pg.tap('[data-reopen=wx1]'); pg.wait_for_timeout(700)
    ck(t+'✎ öffnet die Whoop-Einheit wieder',pg.locator('#m-todo .todo[data-id=wx1]').count()==1 and wx()[0].get('f') is None,wx())
    ck(t+'Keine Fehler',not errs,errs)
    b.close()
with sync_playwright() as p:
    run(p,390,844,'handy'); run(p,820,1180,'ipad'); run(p,390,844,'handy','jungle')
srv.shutdown(); print('Fehler:',fails); sys.exit(1 if fails else 0)
