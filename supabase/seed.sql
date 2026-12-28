-- Fictional data for a fresh assessment tenant. Link auth accounts separately.
set search_path=f3,public;
set timezone='Asia/Kuala_Lumpur';
insert into labs values('EL','Electronics Lab'),('OP','Optics Lab');
insert into staff(id,lab,name,role,active) values
 ('M1','EL','Nadia Tan','manager',true),('M2','EL','H. Wong','manager',true),
 ('T1','EL','A. Lim','technician',true),('T2','EL','S. Raj','technician',true),
 ('T3','EL','B. Lee','technician',false),('FX','EL','Integration desk','integration',true),
 ('MX','OP','T. Gan','manager',true);
insert into assets(id,lab,name,asset_type,calibration_valid_to) values
 ('OSC-04','EL','Oscilloscope','Measurement',current_date-5),
 ('PS-02','EL','DC power supply','Power',current_date+100),
 ('GEN-06','EL','Signal generator','Signal source',current_date+70),
 ('DMM-08','EL','Digital multimeter','Measurement',current_date+30),
 ('SA-03','EL','Spectrum analyser','Measurement',current_date+150),
 ('FG-11','EL','Function generator','Signal source',current_date+60),
 ('LZR-01','OP','Laser module','Optical source',current_date+60);
insert into alert_policies values('Repair','1 day','1 hour'),('Calibration','2 days','1 hour'),('Preventive','1 day','2 hours');
insert into service_plans(id,asset,kind,owner_id,approved_by,anchor,months,lead,occurrence,next_due)
 values ('P-18','PS-02','Preventive','T1','M1',current_date+2,6,7,1,(current_date+2+interval '6 months')::date),
 ('P-09','GEN-06','Calibration','T2','M1',current_date-1,3,7,1,(current_date-1+interval '3 months')::date);
insert into faults(id,asset,category,priority,target_at) values
 ('F-72','OSC-04','Intermittent display','High',current_date+1+time '17:00'),
 ('F-81','DMM-08','Probe connection','Normal',current_date+3+time '14:00'),
 ('F-90','SA-03','Cooling fan','High',current_date+1+time '16:00'),
 ('F-92','FG-11','Output drift','Normal',current_date+4+time '16:00'),
 ('F-99','LZR-01','Lens mount','Normal',current_date+1+time '09:00');
insert into tasks(id,asset,kind,fault_id,original_due_at,hold)
 select case id when 'F-72' then 'T-014' when 'F-81' then 'T-017' when 'F-90' then 'T-018' when 'F-92' then 'T-019' else 'T-999' end,
 asset,'Repair',id,target_at,true from faults;
insert into tasks(id,asset,kind,plan_id,original_due_at,state) values
 ('T-015','PS-02','Preventive','P-18',current_date+2+time '17:00','Queued'),
 ('T-016','GEN-06','Calibration','P-09',current_date-1+time '17:00','Assigned');
insert into assignments(id,task_id,technician,assigned_by,start_at,end_at,due_at,issued_at) values
 ('WO-000','T-016','T2','M1',current_date-1+time '09:00',current_date-1+time '10:00',current_date-1+time '16:00',current_date-2);
alter sequence plan_seq restart with 101;
select refresh_holds(id) from assets;
select tick();
reset search_path;
reset timezone;

