// Run once per fresh project. Only hashes leave this directory.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
mkdirSync(".local", { recursive: true });
const file = ".local/access.json";
const ids = [
  "M1",
  "M2",
  "T1",
  "T2",
  "FX",
  "MX",
  "QM1",
  "QM2",
  "QT1",
  "QT2",
  "QFX",
];
if (!existsSync(file))
  writeFileSync(
    file,
    JSON.stringify(
      Object.fromEntries(
        ids.map((id) => [
          id,
          {
            email: id.toLowerCase() + "@lab7017.example.com",
            password: randomBytes(15).toString("base64url"),
          },
        ]),
      ),
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
const users = JSON.parse(readFileSync(file));
const values = Object.entries(users)
  .map(([id, u]) => {
    if (
      !ids.includes(id) ||
      u.email !== id.toLowerCase() + "@lab7017.example.com"
    )
      throw Error("Unexpected account");
    return (
      "('" +
      id +
      "','" +
      u.email +
      "','" +
      bcrypt.hashSync(u.password, 10) +
      "')"
    );
  })
  .join(",\n");
writeFileSync(
  ".local/provision.sql",
  `do $$
declare r record; k uuid;
begin
 for r in select * from (values ${values}) as s(id,email,hash) loop
  k:=gen_random_uuid();
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
  values('00000000-0000-0000-0000-000000000000',k,'authenticated','authenticated',r.email,r.hash,now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
  insert into auth.identities(user_id,provider_id,identity_data,provider,created_at,updated_at) values
  (k,k::text,jsonb_build_object('sub',k::text,'email',r.email,'email_verified',true),'email',now(),now());
  update f3.staff set uid=k where id=r.id and uid is null;
  if not found then raise exception 'No free staff record for %',r.id;end if;
 end loop;
end $$;`,
);
console.log("Access file written to .local/access.json. Keep private.");
