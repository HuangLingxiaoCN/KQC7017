-- Separate lab for repeatable live checks, never shares staff with the walkthrough.
insert into f3.labs values('QA','Validation Lab');
insert into f3.staff(id,lab,name,role) values
 ('QM1','QA','QA Manager A','manager'),('QM2','QA','QA Manager B','manager'),
 ('QT1','QA','QA Technician A','technician'),('QT2','QA','QA Technician B','technician'),('QFX','QA','QA Bridge','integration');
insert into f3.assets(id,lab,name,asset_type,calibration_valid_to) values
 ('QA-OSC','QA','QA Oscilloscope','Measurement',current_date-1),
 ('QA-DMM','QA','QA Meter','Measurement',current_date+30);
select f3.refresh_holds('QA-OSC');
