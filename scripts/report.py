"""Generate the private assessment package from the archived 28 Dec run.
Run at project root. Inputs: .local/author.json (name, matric, group),
.local/access.json, test-results/{dual,plan,conflict,dual-complete,dual-history}.png,
result JSON files and docs/QA.md. Set F3_FONTS to a Calibri font directory.
"""
from pathlib import Path
import json,os,re
from xml.sax.saxutils import escape
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.graphics import renderPDF
from pypdf import PdfReader
from PIL import Image

def read_json(name):
    return json.loads(Path(name).read_text(encoding="utf8"))

author=read_json('.local/author.json')
accounts=read_json('.local/access.json')
test=Path('test-results')
results={k:read_json(test/(k+'.json')) for k in ['workflow','live','browser','schedule']}
assert results['workflow']['completed'] and len(results['live']['trace'])==9
assert len(results['browser']['notes'])==6 and results['schedule']['initial']['escalations']==results['schedule']['later']['escalations']
flow=results['workflow']
assert flow['paired'] and flow['conflict']
task,other,first,second,day=(flow[k] for k in ('task','losingTask','first','second','day'))
group=author['group']
name=author['name']
sid=author['matric']
app="https://huanglingxiaocn.github.io/KQC7017/"
repo="https://github.com/HuangLingxiaoCN/KQC7017"
out=Path('output/pdf')
out.mkdir(parents=True,exist_ok=True)
pdf=out/f"Group {group}.pdf"
fonts=Path(os.environ.get("F3_FONTS","C:/Windows/Fonts"))
for font,fn in [('Cal','calibri'),('Bold','calibrib'),('Mono','consola')]:
    pdfmetrics.registerFont(TTFont(font,str(fonts/(fn+'.ttf'))))
pdfmetrics.registerFontFamily("Cal",normal='Cal',bold='Bold')
W,H=A4
L=41
R=W-L
CW=R-L
nv='#102C42'
ink='#203E50'
teal='#006D64'
muted='#50697A'
line='#D5E3E9'
mist='#F1F6F8'
mint='#E1F5EF'
white='#FFFFFF'
c=canvas.Canvas(str(pdf),pagesize=A4,pageCompression=1)
c.setAuthor(name)
c.setTitle('KQC7017 | Program Design and Implementation | Group '+group)
def box(x,y,w,h,col):
    c.setFillColor(HexColor(col));c.rect(x,H-y-h,w,h,fill=1,stroke=0)
def txt(x,y,s,size=11,font='Cal',col=ink,right=False):
    c.setFillColor(HexColor(col));c.setFont(font,size)
    if right:c.drawRightString(x,H-y,s)
    else:c.drawString(x,H-y,s)
def para(x,y,w,s,size=11.6,col=ink,font='Cal',lead=None,draw=True):
    p=Paragraph(s,ParagraphStyle('p',fontName=font,fontSize=size,textColor=HexColor(col),leading=lead or size*1.30,splitLongWords=1))
    h=p.wrap(w,1000)[1]
    if draw:p.drawOn(c,x,H-y-h)
    return y+h
def page(n,topic,title):
    if n>1:c.showPage()
    box(0,0,W,5,teal)
    txt(L,32,'KQC7017    /    SYSTEM ANALYSIS AND DESIGN',9.2,'Bold',nv)
    txt(R,32,'GROUP '+group.upper()+'    /    F3',9.2,'Bold',teal,True)
    box(L,43,CW,0.8,line)
    txt(L,70,topic,10.2,'Bold',teal)
    txt(L,103,title,26,'Bold',nv)
    box(L,794,CW,.8,line)
    txt(L,812,f'{name}   /   {sid}     ·     Universiti Malaya',9.3,'Cal',muted)
    txt(R,812,f'F3    /    SCHEDULE TASKS      ·      {n:02} / 08',9.2,'Bold',teal,True)
def title(y,s):
    txt(L,y+15,s,15.4,'Bold',nv)
    return y+24
def note(y,s):
    h=para(L+13,0,CW-26,s,11,teal,draw=False)+20
    box(L,y,CW,h,mint);box(L,y,3,h,teal)
    para(L+13,y+9,CW-26,s,11,teal)
    return y+h
def table(y,widths,head,rows,fs=10.7,pad=6):
    assert abs(sum(widths)-CW)<0.1
    for i,row in enumerate([head]+rows):
        assert len(row)==len(widths)
        h=max(para(0,0,w-pad*2,escape(v),fs,draw=False,lead=fs*1.22,font='Bold' if i==0 or j==0 else 'Cal') for j,(w,v) in enumerate(zip(widths,row)))+2*pad
        box(L,y,CW,h,nv if i==0 else mist if i%2 else white)
        x=L
        for j,(w,v) in enumerate(zip(widths,row)):
            cl=white if i==0 else teal if v=='Pass' or j==0 else ink
            para(x+pad,y+pad-0.8,w-pad*2,escape(v),fs,cl,'Bold' if not i or not j or v=='Pass' else 'Cal',lead=fs*1.22)
            x+=w
        y+=h
        box(L,y,CW,.5,line)
    return y
def shot(file,x,y,w,h,area=None):
    path=test/(file+'.png')
    iw,ih=Image.open(path).size
    a,b,r,d=area or (0,0,iw,ih)
    factor=min(w/(r-a),h/(d-b))
    dx=x+(w-(r-a)*factor)/2
    dh=(d-b)*factor
    c.saveState()
    cp=c.beginPath();cp.rect(dx,H-y-dh,(r-a)*factor,dh);c.clipPath(cp,stroke=0)
    c.drawImage(str(path),dx-a*factor,H-y-(ih-b)*factor,width=iw*factor,height=ih*factor)
    c.restoreState()
    c.setStrokeColor(HexColor(line));c.setLineWidth(.6);c.rect(dx,H-y-dh,(r-a)*factor,dh,stroke=1,fill=0)
    return y+dh
def link(y,label,url):
    txt(L+12,y,label,9.7,'Bold',muted)
    txt(L+12,y+16,url,11.3,'Bold',teal)
    c.linkURL(url,(L+10,H-y-21,L+345,H-y-2),relative=0)
def cap(y,t):
    return para(L,y,CW,t,10.1,muted)
def end(y):
    print('Last content at',round(y))
    if y>789:raise ValueError('Page overflow')

page(1,'PROGRAM DESIGN & IMPLEMENTATION     /     SEMESTER 1, 2026–2027','F3 Schedule Tasks')
txt(L,126,'UM Laboratory Equipment & Facilities Maintenance Software System',12.1,'Bold',ink)
txt(L,145,f'{name}   ({sid})     /     Group {group}     /     28 December 2026',10.6,'Cal',muted)
y=para(L,162,CW,'A repaired oscilloscope can still be overdue for calibration. Labwork lets a laboratory manager schedule work, assign a technician and follow verification while keeping the equipment restriction visible. The technician receives a personal work list on a phone.',12.1)
box(L,224,CW,104,mist)
link(244,'DEPLOYED APPLICATION',app)
link(287,'SOURCE REPOSITORY',repo)
qr=QrCodeWidget(app);qr.barWidth=90;qr.barHeight=90
drawing=Drawing(90,90);drawing.add(qr);renderPDF.draw(drawing,c,R-100,H-321)
y=para(L,340,CW,'<b>Assessor access.</b> Open the link on a computer. Sign in as Manager A on the left and A. Lim on the right using the separate access sheet. Scan the code on a phone for the individual mobile view.',11)
y=shot('dual',L,y+12,CW,283)
y=cap(y+8,'Figure 1. Side by side mode. The manager sees the full queue. Here S. Raj signs in on the phone to inspect the overdue generator order WO-000.')
y=note(y+15,'<b>Deployment scope.</b> GitHub Pages serves the responsive client. Supabase provides authentication, PostgreSQL, live updates and scheduled processing. The test lab uses fictional records and simulated external events.')
end(y)
page(2,'01     /     USER-CENTRED DESIGN','From a proposal to a work order')
y=para(L,121,CW,'The four Figma screens share one responsive client. The desktop pairs a manager session with a phone simulation. Each user signs in independently. Technicians open new orders from a banner and use My work, Alerts and Profile to review their own records.')
y=table(y+14,[112,193,CW-305],['Use case','User action','Decision and outcome'],[
 ('UC01   Approve a plan','S1 → S2. Enter a proposal or import CSV. Preview the plan and choose Approve or Decline.','Show the policy and dates before saving. A rejected row cancels the entire batch. Decline keeps the current schedule.'),
 ('UC02   Assign a technician','S1 → S3 → S4. Choose a technician, slot and working deadline. Confirm after preview.','Check eligibility, task version and competing bookings again. The original task deadline stays visible.'),
 ('UC03   Update task status','S4 → S1. Read the evidence state and verdict. Reassign failed work from the queue.','The external event closes an attempt or requests rework. F3 preserves the history and recalculates remaining holds.')])
y=title(y+16,'How a manager checks the release date')
y=shot('plan',L,y,CW,292,(119,250,1321,898))
y=cap(y+8,'Figure 2. A six-month calibration plan first due on 15 February 2027 is released on 8 February. The seven-day release lead and the two-day reminder lead have different purposes.')
y=para(L,y+12,CW,'<b>Error recovery.</b> An invalid import identifies the row to correct. The manager can edit and preview again. A draft can be created, reopened, changed and deleted without erasing approved records. A revision closes the previous effective date range and leaves existing deadlines intact.',11.2)
end(y)
page(3,'02     /     PROGRAM LOGIC','Two managers, one available slot')
y=para(L,121,CW,f'Two independent manager sessions previewed different repairs for the same technician on {day}, 09:00–10:00 MYT. Each preview returned an owner-bound token valid for ten minutes. The preview reserved no time.')
conflict_area=(28,157,1051,692) if Image.open(test/'conflict.png').width < 1200 else (120,248,1320,837)
y=shot('conflict',L,y+12,CW,268,conflict_area)
y=cap(y+7,f'Figure 3. {task} obtained {first}. The other manager, working on {other}, received a slot conflict and could choose a different time.')
y=title(y+13,'What happens at confirmation')
y=para(L,y,CW,'The transaction consumes the token, locks the task, checks its version and locks the technician record. A partial unique index permits one active order per task. A range exclusion constraint rejects overlaps for a technician while allowing adjacent bookings. After commit, clients reload authorised records.')
y=title(y+14,'The second attempt keeps the original deadline')
y=table(y,[98,127,CW-225],['Order','Booking / due','Observed F5 sequence and effect'],[
 (first,'09:00–10:00 / 12:00','Received, then Failed. “Signal outside tolerance” remained visible when the manager reassigned the task.'),
 (second,'13:00–14:00 / 15:00',f'Passed. {task} closed with its original 17:00 deadline. Calibration and a separate repair still restricted QA-OSC.')])
y=note(y+13,'The test desk submitted simulated events in rapid succession against example future bookings. The timestamps record test execution. They do not measure a physical repair.')
end(y)
page(4,'03     /     CLOUD PERSISTENCE AND ACCESS','How the ERD maps to PostgreSQL')
y=para(L,121,CW,'The nine logical entities from Part 2 map to the private f3 schema. Supporting tables store lab membership context, manager drafts and short-lived confirmations. All business writes pass through the authenticated f3_api function.')
y=table(y+14,[128,147,CW-275],['Physical table','Key and relationship','Rule enforced'],[
 ('assets','id, lab → labs','Stores type, calibration validity and the remaining restrictions used by the F1 adapter.'),
 ('staff','id, uid → auth.users','The verified identity maps to one active staff record with a lab and role.'),
 ('D1   alert_policies','kind','Shared reminder lead and escalation delay per service category.'),
 ('D1   service_plans','id, asset, kind, owner_id, approved_by','Excludes overlapping effective ranges for the same asset and category.'),
 ('D2   faults','id, asset → assets','Each accepted ticket receives a task ID. Inconsistent replays are rejected.'),
 ('D2   tasks','id, plan_id or fault_id','Exactly one source. Unique fault or plan and original due time. Version detects stale work.'),
 ('D2   assignments','id, task_id, technician','Separates slot, working deadline and end time. Closed attempts remain queryable.'),
 ('D2   review_events','id, order_id','Only an integration identity can send events. Replayed IDs produce no second transition.'),
 ('D3   notices','id, task_id, recipient','Task, recipient, kind and window form a unique delivery key.')],10.5,5.6)
y=title(y+14,'Access and live updates')
y=para(L,y,CW,'The API reads the signed identity on every request. Managers are restricted to one lab. Technician queries filter orders and verification events by assignee. Private tables have row-level security and no direct client grants. Each client can read only its own revision signal. Reconnection triggers a fresh query, with periodic refresh as a fallback.',11.1)
y=title(y+12,'Module boundaries and planning')
y=para(L,y,CW,'This was a single-member implementation. The build sequence was schema, transaction logic, interface, deployment and regression testing. F1 and the staff directory use seeded records. A restricted test desk supplies F2 tickets and F5 events. F4 would consume F1 status. Live integration with other student modules and evidence upload were outside this build.',11.1)
end(y)

page(5,'04     /     AI PROMPT LOG AND ITERATIVE REFINEMENT','How testing changed the implementation')
y=para(L,121,CW,'<b>Tool and task.</b> OpenAI Codex received the development checklist, F3 design decisions and Part 2 data model. The initial request, translated from Chinese, was to follow the checklist, organise the source in KQC7017, maintain Git history and complete the work except video recording.')
y=para(L,y+10,CW,'This English summary combines the requested changes with debugging steps reconstructed from test outputs and commits.',11.1)
rows=[
 ('1   Translate the wireframes','Implement S1–S4 with a manager queue and a technician view.','Prototype controls could switch roles without authentication.','Derive access from the session, remove role switches and check direct links. QA01 and QA12 passed.'),
 ('2   Select the host','Use a free Singapore project and publish from the KQC7017 repository.','The proposed front-end host was Vercel. The selected host was GitHub Pages.','Use a relative Vite base, hash routes and Actions. Reload a mobile work-order URL. QA14 passed.'),
 ('3   Fix the asset calculation','Seed a separate QA lab and recalculate the asset restrictions.','A direct helper call failed because PostgreSQL could not resolve assets.','Set the schema path and business timezone explicitly. Rerun the seed and check holds. Migration 0006.'),
 ('4   Test competing requests','Submit the same fault twice while a different ticket arrives for the same asset.','The first live run stopped with a database deadlock.','Avoid upgrading a foreign-key lock to an incompatible asset lock. Retain range exclusions. Repeat the fault and booking races. QA05 and QA07 passed.'),
 ('5   Reproduce the database','Run the SQL tests from a Windows coursework directory containing Chinese characters.','The native runtime reported an invalid byte sequence. Its launcher also held an output pipe.','Use an isolated temporary runtime and detach the launcher output. A clean clone passed four regression groups.'),
 ('6   Refine delivery','Check the production bundle and inspect the mobile status view.','The initial JS bundle was 507 kB. The phone repeated the empty restriction message.','Split the framework and database libraries. Remove the repeated label. The largest JS file fell to 229 kB. Rerun the browser checks.'),
 ('7   Pair both roles','Adopt the phone preview and test both clients together.','Shared sessions could mix roles. Scaling the frame caused overflow on a laptop.','Isolate both sessions and contain the scaled frame. Check alerts, rework, reload and independent sign-out. QA01, QA06 and QA10.')]
y=table(y+16,[89,130,126,CW-345],['Iteration','Task input','Observed issue','Refinement and evidence'],rows,10.15,5)
y=note(y+16,'<b>Verification trail.</b> Commit e81da84 records the locking fix. Commit f7476ea adds the paired client, tests/dual.mjs and the revised tests/workflow.mjs.')
end(y)
qa=[tuple(x.strip() for x in row.strip('|').split('|')) for row in Path('docs/QA.md').read_text(encoding='utf8').splitlines() if row.startswith('| QA')]
assert len(qa)==14 and all(len(q)==5 and q[-1]=='Pass' for q in qa)
def tests(y,subset):
    return table(y,[43,126,117,CW-329,43],['ID','Test action','Expected','Actual result','Status'],subset,10.55,5.3)
page(6,'05     /     QUALITY ASSURANCE     /     1 OF 2','Plan, persistence and concurrency tests')
y=para(L,121,CW,'Tests ran on 28 December 2026 against the deployed application, the cloud API and a disposable PostgreSQL cluster. The validation lab isolated write tests from demonstration records. API and browser runs used different work orders.')
y=tests(y+14,qa[:7])
y=title(y+15,'Retest after the first live failure')
y=para(L,y,CW,'Duplicate fault intake originally failed with a deadlock. Migration 0007 changed the asset lock to FOR NO KEY UPDATE and serialised confirmation by technician. The repeated fault returned the same task ID. In a separate race, one of two overlapping bookings succeeded and one was rejected.',11.2)
y=title(y+14,'Reproduction')
y=para(L,y,CW,'Build f7476ea passed TypeScript, Vite and four local PostgreSQL test groups. The cloud API and scheduler results use the same database migrations as the first release. The local suite substitutes only the identity context and invokes the scheduler directly. Live runs use Supabase Auth and the cloud scheduler.',11.2)
y=note(y+14,'QA06 measures one run from receipt of the confirmation response to the first visible order. Network conditions affect this interval.')
end(y)
page(7,'05     /     QUALITY ASSURANCE     /     2 OF 2','Recovery, access and delivery tests')
y=para(L,121,CW,'A manager and technician shared a desktop window with independent sign-ins. Another manager and the integration desk ran in two extra contexts. The test checked the same task on both screens after rework.')
y=tests(y+12,qa[7:])
y=title(y+13,'Evidence and limitations')
y=para(L,y,CW,'The deployed site served the compiled application and rejected an anonymous dashboard request with HTTP 401. Scheduler checks compared two observations 66 seconds apart. Browser tests used Chrome on Windows at desktop and emulated phone widths. Hardware-specific touch behaviour and external university services remain unverified.',11.1)
y=para(L,y+10,CW,'The test accounts have independently generated passwords. The assessment instance does not enable the optional leaked-password screen. The authenticated RPC runs with elevated database privileges, checks the caller’s scope and fixes the schema search path. Source code and screenshots contain no account passwords.',11.1)
y=note(y+14,'<b>Assessment access.</b> Follow the links on page 1. The repository includes the test cases and walkthrough. Use the private access sheet for role-based sign-in.')
end(y)
page(8,'APPENDIX     /     BROWSER EVIDENCE','One task across two sessions')
y=para(L,121,CW,f'The manager and technician opened {task} in one browser window. The technician received both assignments through live alerts. After verification, both clients displayed Completed and the remaining equipment restrictions.')
y=shot('dual-complete',L,y+12,CW,310)
y=cap(y+7,f'Figure 4. The manager and technician see the same result for {second}. The 15:00 working deadline and original 17:00 deadline remain distinct.')
y=title(y+12,'How the technician checks both attempts')
left=shot('dual-history',L,y,160,192,(1174,292,1546,834))
right=para(L+177,y+6,CW-177,f'<b>Returned · {first}</b><br/>The first order failed verification. The reason was “Signal outside tolerance”. The original booking remains in History.',11.2)
right=para(L+177,right+10,CW-177,f'<b>Completed · {second}</b><br/>The 13:00 booking passed. The work order closed while the calibration restriction remained in effect.',11.2)
y=cap(max(left,right)+7,'Figure 5. My work → History on the simulated phone. Both captures come from the deployed client.')
end(y)
c.save()
reader=PdfReader(pdf)
assert len(reader.pages)==8
content=' '.join(p.extract_text() for p in reader.pages)
assert all(q[0] in content for q in qa)
assert not any(a['password'] in content for a in accounts.values())
assert {a.get_object()['/A']['/URI'] for a in reader.pages[0]['/Annots']}=={app,repo}
print(pdf,'passed text, link and credential checks')
private=Path('output/private')
private.mkdir(exist_ok=True)
sheet=['# Group '+group+' · F3 assessor access','',
'**Private assessment copy.** Share only through the approved course channel. Do not commit or record these passwords. All accounts use fictional lab data.','',
f'[Open Labwork]({app}) · [Source code]({repo})','',
'| Session | Email | Password | Purpose |','|---|---|---|---|']
for code,role,purpose in [('M1','Manager A','Approve plans and assign work'),('M2','Manager B','Test a conflicting reservation'),('T1','A. Lim','Receive new orders on a phone'),('T2','S. Raj','Inspect WO-000 and a reminder'),('FX','Integration desk','Send simulated F2 tickets and F5 events')]:
    user=accounts[code]
    sheet.append('| '+role+' | `'+user['email']+'` | `'+user['password']+'` | '+purpose+' |')
sheet+=['','## Quick evaluation','',
f'1. Open [Side by side]({app}#both) on a computer. Sign in as Manager A on the left and A. Lim on the phone. For a sample order use S. Raj instead. Open [Desktop]({app}?client=desktop) in two fresh tabs for Manager B and the integration desk. Use the main URL on a phone for a single mobile view.',
'2. In A, open New plan. Preview a schedule and decline it, or approve one for a new asset and category. Use Plans to edit a draft or revise an approved schedule. Select a status and export CSV from the queue.',
'3. In A choose T-014 if still queued. In B choose a different queued task. Select A. Lim, the same free future date and 09:00–10:00. Preview both, then confirm A followed by B. B should see a conflict. A. Lim can tap the incoming banner or open My work → Active.',
'4. In the integration desk select that order. Send Received with an evidence reference, then Failed with a reason. In A choose Reassign at 13:00. Select the new order in the desk and send Passed. Check the original deadline, both attempts and any remaining restrictions.',
'5. Records persist. If a sample has already been used, create a fresh F2 ticket from the integration desk using a unique ID, OSC-04, a category and a future target. Use another ticket for the second manager if needed. The order numbers are generated and may differ from the report.',
'6. Check My work → History. On the phone use Profile → Sign out. Sign out of the other sessions separately. Never enter personal or university credentials.']
(private/'Assessor_Access.md').write_text('\n'.join(sheet)+'\n',encoding='utf8')
