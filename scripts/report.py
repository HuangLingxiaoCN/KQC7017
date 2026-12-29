"""Generate the hosted login revision with the v1.3.0 release evidence (29 Dec MYT).
Run at project root. Inputs: .local/author.json (name, matric, group),
test-results/release-130/{dual,plan,conflict,dual-complete,dual-history,active,history}.png,
workflow, browser, live and schedule JSON files in that same folder and docs/QA.md. Set F3_FONTS to a Calibri font directory.
Run npm run test:login for test-results/login-local screenshots and checks.json.
The four demo accounts are read from README.md.
Optional: set F3_FIGMA_URL for a private design link and F3_REPORT_DIR for a review copy.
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
from pypdf import PdfReader, PdfWriter
from pypdf.generic import Fit
from io import BytesIO
from PIL import Image

def read_json(name):
    return json.loads(Path(name).read_text(encoding="utf8"))

author=read_json('.local/author.json')
root=Path('test-results')
test=root/'release-130'
login_dir=root/'login-local'
access=[tuple(v.strip() for v in row.strip('|').split('|')) for row in Path('README.md').read_text(encoding='utf8').splitlines() if row.startswith(('| Manager |','| Technician |'))]
assert len(access)==4 and len({v[2] for v in access})==4
assert all(len(v)==4 and v[2].endswith('@labwork.test') for v in access)
checks=read_json(login_dir/'checks.json')['checks']
assert [v['id'] for v in checks]==[f'L{i:02}' for i in range(1,9)]
paired_url='https://huanglingxiaocn.github.io/KQC7017/#both'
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
figma=os.environ.get('F3_FIGMA_URL','')
figma_label='<b>Figma prototype (S1–S4)</b>'
if figma:
    if not re.fullmatch(r'https://www[.]figma[.]com/(design|proto)/[A-Za-z0-9_-]+',figma):
        raise ValueError('Expected a Figma design or prototype URL without query parameters')
    figma_label=f'<link href="{figma}" color="#006D64">{figma_label}</link>'
out=Path(os.environ.get('F3_REPORT_DIR','output/pdf'))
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
    txt(R,812,f'F3    /    SCHEDULE TASKS      ·      {n:02} / 10',9.2,'Bold',teal,True)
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
    path=(login_dir if file in ('login','signed-in') else test)/(file+'.png')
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
txt(L,145,f'{name}   ({sid})     /     Group {group}     /     29 December 2026     /     Role-based sign-in',10.6,'Cal',muted)
y=para(L,160,CW,'Labwork helps managers schedule maintenance and assign technicians. Technicians see their own orders on a phone. A repair can be complete while the equipment still needs calibration.',11.7)
y=title(y+11,'Assessor accounts for the online application')
y=para(L,y,CW,'Open <link href="'+paired_url+'" color="#006D64"><b>'+paired_url+'</b></link> and sign in to each pane separately. Use only the fictional accounts below.',11.1)
y=table(y+10,[93,99,187,CW-379],['Role','Name','Email address','Password'],access,11.4,5.2)
y=para(L,y+10,CW,'<b>Quick check.</b> Sign in as Nadia Tan on the left and A. Lim on the right. The phone shows WO-000. Sign out from the desktop header or the phone’s Profile tab. Page 10 covers access tests.',10.8)
y=shot('signed-in',L,y+10,CW,181)
y=cap(y+5,'Figure 1. The manager and technician have independent sessions on the same computer.')
y+=10
box(L,y,CW,99,mist)
link(y+17,'PUBLIC APPLICATION   /   SIGN IN',app)
link(y+60,'SOURCE REPOSITORY   /   PUBLIC RELEASE',repo)
qr=QrCodeWidget(app);qr.barWidth=88;qr.barHeight=88
drawing=Drawing(88,88);drawing.add(qr);renderPDF.draw(drawing,c,R-99,H-y-94)
y=para(L,y+106,CW,'The QR code opens the live application. These four public teaching accounts also work locally with npm run local. Cloud changes persist. Use fictional data only.',10.5,muted)
end(y)
page(2,'01     /     USER-CENTRED DESIGN','From a proposal to a work order')
y=para(L,119,CW,'The '+figma_label+' separates the manager’s schedule from the technician’s work list. The web version uses a responsive phone view in place of a separate mobile app. Each pane requires a separate sign-in so assessors can follow one order under two roles.',11.2)
y=table(y+11,[111,185,CW-296],['Use case and tests','User action','State change or recovery'],[
 ('UC01   Approve a plan · QA02–05, QA15–17','S1 → S2. Enter a plan or import a CSV. Check the dates and policy before approval.','Plans displays the ID and next due date. One invalid row cancels the batch. Declining leaves the schedule unchanged.'),
 ('UC02   Assign a technician · QA06–08','S1 → S3 → S4. Preview a free slot and confirm. A preview does not reserve time.','Queued or Rework required becomes Assigned. If another manager takes the slot, choose a new time and preview again.'),
 ('UC03   Update task status · QA09–11','S4 → S1. Review the F5 verdict. Reassign failed work and check the equipment holds.','Received sets Pending verification. Failed sets Rework required. Passed sets Completed. Other holds may remain.')],10.5,5.2)
y=title(y+11,'How a manager checks the release date')
y=shot('plan',L,y,CW,265,(119,250,1321,898))
y=cap(y+6,'Figure 2. The calibration repeats every six months. The first task is due on 15 February 2027. A seven-day lead releases it on 8 February. The policy schedules a reminder two days before the deadline.')
y=title(y+9,'From the screen to the database')
y=para(L,y,CW,'The views in <b>src/pages/</b> collect input and show validation errors. <b>src/client.tsx</b> handles navigation and refreshes each view. <b>src/services/api.ts</b> sends the request to the API. PostgreSQL checks the role and current record version before saving a revision. A stale edit requires a fresh copy of the plan.',11)
end(y)
page(3,'02     /     PROGRAM LOGIC','Two managers, one available slot')
y=para(L,121,CW,f'In the cloud release, two managers previewed different repairs for the same technician on {day}, 09:00–10:00 MYT. Each preview returned an owner-bound token valid for ten minutes. The preview reserved no time.')
conflict_area=(28,157,1051,692) if Image.open(test/'conflict.png').width < 1200 else (120,248,1320,837)
y=shot('conflict',L,y+12,CW,268,conflict_area)
y=cap(y+7,f'Figure 3. {task} obtained {first}. The other manager, working on {other}, received a slot conflict and could choose a different time.')
y=title(y+13,'What happens at confirmation')
y=para(L,y,CW,'The transaction consumes the token, locks the task, checks its version and locks the technician record. A partial unique index permits one active order per task. A range exclusion constraint rejects overlaps for a technician while allowing adjacent bookings. After commit, clients reload records for the selected profile.')
y=title(y+14,'The second attempt keeps the original deadline')
y=table(y,[98,127,CW-225],['Order','Booking / due','Observed F5 sequence and effect'],[
 (first,'09:00–10:00 / 12:00','Received, then Failed. “Signal outside tolerance” remained visible when the manager reassigned the task.'),
 (second,'13:00–14:00 / 15:00',f'Passed. {task} closed with its original 17:00 deadline. Calibration and a separate repair still restricted QA-OSC.')])
y=note(y+13,'The test desk submitted simulated events in rapid succession against example future bookings. The timestamps record test execution. They do not measure a physical repair.')
end(y)
page(4,'03     /     CLOUD PERSISTENCE AND ACCESS','How the ERD maps to PostgreSQL')
y=para(L,120,CW,'The nine entities in the Part 2 ERDs map to tables in the f3_demo schema. The primary key is <b>id</b> in eight tables and <b>kind</b> in alert_policies. Arrows identify foreign keys. The database also stores drafts, lab records and short-lived booking confirmations.',11.1)
y=table(y+12,[107,193,CW-300],['Table / store','Foreign key → target','Rule or effect'],[
 ('assets','lab → labs.id','The F1 adapter tracks calibration and other restrictions for each asset.'),
 ('staff','lab → labs.id','The API checks the profile’s role, lab and active status.'),
 ('D1   alert_policies','One key per service category.','The category sets the reminder lead time and escalation delay.'),
 ('D1   service_plans','asset → assets.id, kind → alert_policies.kind, owner_id and approved_by → staff.id','Only one active plan can cover an asset and category. A revision keeps its ID. Deletion stops releases.'),
 ('D2   faults','asset → assets.id','A repeated ticket with the same details returns the existing task.'),
 ('D2   tasks','asset → assets.id, kind → alert_policies.kind, plan_id → service_plans.id, fault_id → faults.id','A task has one source. Purging a plan moves its ID to original_plan_id as a historical value. The task and its orders remain.'),
 ('D2   assignments','task_id → tasks.id, technician and assigned_by → staff.id','A task has at most one active order. Closed attempts remain in its history.'),
 ('D2   review_events','order_id → assignments.id','Only Events can submit a verdict. Replaying the same event has no further effect.'),
 ('D3   notices','task_id → tasks.id, recipient → staff.id','Task, recipient, kind and window identify one delivery.')],10.25,4.7)
y=title(y+12,'Access and live updates')
y=para(L,y,CW,'The server checks the password, then identifies the staff member from a four-hour session. PostgreSQL checks the role, lab and active status on each request. Managers can use the Events simulator. Technicians see only their orders. Changes trigger a fresh read through server-sent events locally and Supabase Realtime on GitHub Pages.',10.85)
y=title(y+11,'Module boundaries and planning')
y=para(L,y,CW,'As the sole developer, I mapped the ERD to PostgreSQL, built the transactions and React views, then deployed to GitHub Pages and tested both roles in Chrome. Both views share task IDs and status labels. Two submissions of one F2 ticket produced a single task (QA05). Simulated F5 verdicts drove rework and completion while the F1 adapter retained other holds (QA09–10). F1 and staff data were seeded. F4 would read F1 status. No other student system was connected.',10.95)
end(y)
page(5,'04     /     AI PROMPT LOG AND ITERATIVE REFINEMENT','How testing changed the implementation')
y=para(L,121,CW,'<b>Tool and task.</b> OpenAI Codex received the development checklist, F3 design decisions and Part 2 data model. The initial request, translated from Chinese, was to follow the checklist, organise the source in KQC7017, maintain Git history and complete the work except video recording.')
y=para(L,y+10,CW,'These entries summarise prompts and test findings. Pages 9 and 10 cover plan editing, navigation and the later return to role-based sign-in.',11.1)
rows=[
 ('1   Translate the wireframes','Implement S1–S4 with a manager queue and a technician view.','The initial build required separate accounts.','Scope results by role and test direct links. The later demo request changed how profiles open.'),
 ('2   Select the host','Use a free Singapore project and publish from the KQC7017 repository.','The proposed front-end host was Vercel. The selected host was GitHub Pages.','Use a relative Vite base, hash routes and Actions. Reload a mobile work-order URL. QA14 passed.'),
 ('3   Fix the asset calculation','Seed a separate QA lab and recalculate the asset restrictions.','A direct helper call failed because PostgreSQL could not resolve assets.','Set the schema path and business timezone explicitly. Rerun the seed and check holds. Migration 0006.'),
 ('4   Test competing requests','Submit the same fault twice while a different ticket arrives for the same asset.','The first live run stopped with a database deadlock.','Avoid upgrading a foreign-key lock to an incompatible asset lock. Retain range exclusions. Repeat the fault and booking races. QA05 and QA07 passed.'),
 ('5   Reproduce the database','Run the SQL tests from a Windows coursework directory containing Chinese characters.','The native runtime reported an invalid byte sequence. Its launcher also held an output pipe.','Use an isolated temporary runtime and detach the launcher output. A clean clone passed four regression groups.'),
 ('6   Refine delivery','Check the production bundle and inspect the mobile status view.','The initial JS bundle was 507 kB. The phone repeated the empty restriction message.','Split the framework and database libraries. Remove the repeated label. The largest JS file fell to 229 kB. Rerun the browser checks.'),
 ('7   Pair both roles','Adopt the phone preview and test both clients together.','Shared sessions could mix roles. Scaling the frame caused overflow on a laptop.','Contain the frame and check alerts, rework and refresh. QA06 and QA10.'),
 ('8   Remove sign-in','Open desktop and phone directly with no credentials.','Private lab history must stay outside the public demo.','Seed an isolated schema. Default to manager and technician views. Test anonymous access to both APIs. QA01 and QA12.')]
y=table(y+16,[89,130,126,CW-345],['Iteration','Task input','Observed issue','Refinement and evidence'],rows,10.15,5)
y=note(y+16,'<b>Verification trail.</b> Commit e81da84 records the locking fix. Commit f7476ea added the paired client. Commit fa21f8e introduced direct access to the isolated demo.')
end(y)
qa=[tuple(x.strip() for x in row.strip('|').split('|')) for row in Path('docs/QA.md').read_text(encoding='utf8').splitlines() if row.startswith('| QA')]
assert [q[0] for q in qa]==[f'QA{i:02}' for i in range(1,20)]
assert all(len(q)==5 and q[-1] in ('Pass','Fail') for q in qa)
for ref in (task,other,first,second,results['live']['plan'],results['live']['overdue'],*results['schedule']['later']['generated']):
    assert ref in str(qa), f'QA.md does not match release evidence for {ref}'
def tests(y,subset):
    return table(y,[43,126,117,CW-329,43],['ID','Test action','Expected','Actual result','Status'],subset,10.55,5.3)
page(6,'05     /     QUALITY ASSURANCE     /     1 OF 3','Plan, persistence and concurrency tests')
y=para(L,121,CW,'QA01–QA19 document the earlier v1.3.0 release on 29 December 2026 (MYT). Cloud writes used the Validation Lab. QA13 also used a local fixture. QA15–QA19 ran locally. For the new sign-in behaviour, see L01–L08 on page 10.')
y=tests(y+14,qa[:7])
y=title(y+15,'Retest after the first live failure')
y=para(L,y,CW,'Duplicate fault intake originally failed with a deadlock. Migration 0007 changed the asset lock to FOR NO KEY UPDATE and serialised confirmation by technician. The repeated fault returned the same task ID. In a separate race, one of two overlapping bookings succeeded and one was rejected.',11.2)
y=title(y+14,'Reproduction')
y=para(L,y,CW,'Release v1.3.0 (dae6b1c) passed TypeScript, Vite and seven local PostgreSQL test groups. Browser tests used the public demo without credentials. The API tests wrote to its Validation Lab. Two scheduler observations checked the same release and notifications.',11.2)
y=note(y+14,'QA06 measures one run from receipt of the confirmation response to the first visible order. Network conditions affect this interval.')
end(y)
page(7,'05     /     QUALITY ASSURANCE     /     2 OF 3','Recovery, access and delivery tests')
y=para(L,121,CW,'The browser test used two manager sessions, a technician view and an Events window. Both role views showed the same outcome after rework. QA13 compared the CSV with the full filtered result across pages.')
y=tests(y+12,qa[7:14])
y=title(y+13,'Evidence and limitations')
y=para(L,y,CW,'The deployed site served the compiled application and rejected an anonymous request to the original private API with HTTP 401. Scheduler checks compared two observations 66 seconds apart. Browser tests used Chrome on Windows at desktop and emulated phone widths. Hardware-specific touch behaviour and external university services remain unverified.',11.1)
y=para(L,y+10,CW,'The hosted version requires sign-in. Its shared cloud records are separate from the local login tests. The local server starts with fresh practice data. Changes survive browser refreshes and reset when the server stops.',11.1)
y=note(y+14,'<b>Assessment access.</b> Open the live application on page 1. Use a manager account on the left and a technician account on the right.')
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
page(9,'05     /     QUALITY ASSURANCE     /     3 OF 3     ·     LOCAL REGRESSION','Plan changes and recovery')
y=para(L,121,CW,'The manager changed P-112 to a three-month interval and kept the first due date. Delete moved it to History. From there, the manager could restore it or permanently delete it.',11.4)
y=shot('active',L,y+9,CW,112)
y=shot('history',L,y+7,CW,112)
y=cap(y+6,'Figure 6. P-112 before and after deletion in the local validation lab. History contains deleted plans only.')
y=title(y+10,'How the prompts changed')
y=para(L,y,CW,'<b>9   Plan revisions (paraphrased).</b> The first prompt asked to change P-111 from six months to three. The preview flagged an overlap. The follow-up asked to keep the ID and valid date, reject stale edits and protect existing tasks. QA15–17 verified the fix and recovery (66e01fd, dae6b1c).',10.65)
y=para(L,y+6,CW,'<b>10   Navigation (paraphrased).</b> Split Active and History. Give each list and the queue 5, 10 or 20 rows per page. Keep Plans visible on Events. QA18–19 verified paging and both managers’ return paths (dae6b1c).',10.65)
y=title(y+10,'Local regression checks')
y=table(y,[42,128,119,CW-332,43],['ID','Test action','Expected','Actual result','Status'],qa[14:],10.1,4.2)
end(y)
page(10,'06     /     SECURITY AND LOCAL VERIFICATION','Role-based sign-in')
y=para(L,120,CW,'<b>Iteration 11 · Restore sign-in.</b> The earlier demo let a visitor choose a profile. The follow-up request asked for two accounts per role. The current version checks credentials before showing records. Changing a URL parameter cannot select another staff member.',11.1)
y=shot('login',L,y+9,CW,192)
y=cap(y+5,'Figure 7. The manager signs in on the desktop. The technician signs in separately on the phone.')
y=title(y+9,'Local sign-in checks')
evidence=[
 ('Open both panes','Hide all records until sign-in.','Both panes showed sign-in forms only.'),
 ('Try an invalid password and swap roles','Reject all three attempts.','The wrong password and both wrong-role attempts were refused.'),
 ('Sign in and reload','Keep both identities.','Nadia Tan retained the queue. A. Lim retained WO-000.'),
 ('Open Events and return to Plans','Keep the signed-in manager.','H. Wong remained signed in despite a URL specifying person=1.'),
 ('Sign out separately and change technician','Keep the other session active.','S. Raj could not see WO-000 and remained signed in after manager logout.'),
 ('Assign T-014 to S. Raj','Deliver without a manual refresh.','A phone alert opened the new order.'),
 ('Open another user’s order on a phone','Fit narrow screens and deny access.','Sign-in fit 320 and 390 px. S. Raj could not open A. Lim’s WO-000.'),
 ('Check session and action permissions','Reject revoked sessions and restricted actions.','Invalid and revoked sessions returned 401. Forbidden actions returned 403.')]
y=table(y,[40,123,130,CW-337,44],['ID','Test action','Expected','Observed','Status'],[(check['id'],*row,'Pass') for check,row in zip(checks,evidence)],10.15,4.1)
y=note(y+12,'<b>Database checks.</b> PostgreSQL checks bcrypt hashes and stores a digest of each session key. Tests confirmed a 30-second lock after five wrong passwords, recovery after the lock, and denial for disabled accounts and expired sessions. Browser tests used Chrome with simulated phone widths and fictional data.')
end(y)
c.save()
src=PdfReader(BytesIO(pdf.read_bytes()))
sections=[
 ("Program Design & Implementation",1,[]),
 ("1   User-centred design",2,[(2,"From a proposal to a work order"),(2,"How a manager checks the release date"),(2,"From the screen to the database")]),
 ("2   Program logic",3,[(3,"Two managers, one available slot"),(3,"What happens at confirmation"), (3,"The second attempt keeps the original deadline")]),
 ("3   Cloud persistence and access",4,[(4,"How the ERD maps to PostgreSQL"),(4,"Access and live updates"),(4,"Module boundaries and planning")]),
 ("4   AI prompt log and iterative refinement",5,[(5,"How testing changed the implementation")]),
 ("5   Quality assurance",6,[(6,"Plan, persistence and concurrency tests"),(6,"Retest after the first live failure"),(6,"Reproduction"),(7,"Recovery, access and delivery tests"),(7,"Evidence and limitations")]),
 ("Appendix   Browser evidence",8,[(8,"One task across two sessions"),(8,"How the technician checks both attempts"),(9,"Plan changes and recovery"),(9,"How the prompts changed"),(9,"Local regression checks")]),
 ("6   Security and local verification",10,[(10,"Role-based sign-in"),(10,"Local sign-in checks")])]
headings={}
for i,p in enumerate(src.pages,1):
 def locate(t,cm,tm,font,size):
  if t.strip() and size>=14:
   headings[i,t.strip()]=round(tm[5]+cm[5]+size+14)
 p.extract_text(visitor_text=locate)
writer=PdfWriter(clone_from=src)
writer.page_mode='/UseOutlines'
expected=[]
for num,(section,page,children) in enumerate(sections):
 parent=writer.add_outline_item(title=section,page_number=page-1,is_open=True,fit=Fit.fit())
 expected.append((1,section,page,None))
 for j,(target,heading) in enumerate(children,1):
  label=f"{(num if num<6 else 'A' if num==6 else 6)}.{j}   {heading}"
  top=headings[target,heading]
  if top>700:top=None
  writer.add_outline_item(title=label,page_number=target-1,parent=parent,fit=Fit.fit() if top is None else Fit.fit_horizontally(top))
  expected.append((2,label,target,top))

with pdf.open("wb") as dest: writer.write(dest)
reader=PdfReader(pdf)
def outline(items,level=1):
    for item in items:
        if isinstance(item,list):yield from outline(item,level+1)
        else:yield (level,item.title,reader.get_destination_page_number(item)+1,item.top)
assert reader.page_mode=='/UseOutlines' and list(outline(reader.outline))==expected
assert len(reader.pages)==10 and results['browser']['url']==app
assert results['schedule']['plan']==results['live']['plan']
content=' '.join(p.extract_text() for p in reader.pages)
assert all(q[0] in content for q in qa)
assert not re.search(r'(?i)(password=|service_role|access_token=)',content)
assert {a.get_object()['/A']['/URI'] for a in reader.pages[0]['/Annots']}=={app,repo,paired_url}
if figma:
    assert figma in {a.get_object()['/A']['/URI'] for a in reader.pages[1]['/Annots']}
assert all(value in reader.pages[0].extract_text() for row in access for value in row)
assert all(c['id'] in reader.pages[9].extract_text() for c in checks)
print(pdf,'passed text, link and sensitive-label checks')
