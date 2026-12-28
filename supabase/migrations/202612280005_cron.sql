create extension if not exists pg_cron;
select cron.schedule('f3-reminders-and-releases','* * * * *','select f3.tick()');
