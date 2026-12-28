select cron.schedule('f3-demo-reminders','* * * * *','select f3_demo.tick()');
