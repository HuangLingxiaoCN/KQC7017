import { useState } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { client } from "../device";
import { signIn, message } from "../services/api";
export function Brand() {
  return (
    <div className="brand">
      <img alt="" src="./mark.svg" />
      Labwork<span>UM Maintenance</span>
    </div>
  );
}
function Scope() {
  return (
    <svg
      viewBox="0 0 500 260"
      className="scope"
      aria-label="Oscilloscope displaying a reference signal"
      role="img"
    >
      <defs>
        <pattern id="grid" width="24" height="22" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V22" stroke="#396478" fill="none" />
        </pattern>
        <linearGradient id="panel" x2="0.3" y2="1">
          <stop stopColor="#e4f0f0" />
          <stop offset="1" stopColor="#9fb9be" />
        </linearGradient>
      </defs>
      <path d="M40 216v34M433 216v34" stroke="#071e30" strokeWidth="48" />
      <path d="M22 29L69 2h396l31 26v169l-38 41H22Z" fill="#668491" />
      <path d="M17 31L66 4h399l-24 27" fill="#b8cdd0" />
      {Array.from({ length: 15 }, (_, i) => (
        <path
          key={i}
          d={"M" + (120 + i * 10) + " 11l-17 10"}
          stroke="#567582"
          strokeWidth="4"
        />
      ))}
      <rect x="0" y="27" width="465" height="211" rx="18" fill="url(#panel)" />
      <rect x="0" y="28" width="21" height="210" rx="9" fill="#557581" />
      <rect x="449" y="28" width="18" height="210" rx="8" fill="#557581" />
      <rect x="35" y="44" width="261" height="174" rx="9" fill="#213d51" />
      <rect x="43" y="52" width="243" height="157" rx="5" fill="#092538" />
      <rect x="43" y="52" width="243" height="157" fill="url(#grid)" />
      <path d="M44 132H286M168 53V207" stroke="#608899" strokeDasharray="2 4" />
      <path
        d="M44 132q30 -106 60 0t60 0t60 0t60 0"
        stroke="#62efd0"
        strokeWidth="3.4"
        fill="none"
      />
      <path
        d="M44 161h34v-52h59v52h60v-52h59v52h30"
        stroke="#ffbc70"
        strokeWidth="1.8"
        fill="none"
      />
      <g fontFamily="monospace" fontSize="10">
        <text x="52" y="68" fill="#7eefcd">
          CH1 2.00 V
        </text>
        <text x="207" y="199" fill="#ffbc70">
          1.00 ms
        </text>
        <text x="311" y="56" fill="#102c42" fontWeight="bold">
          OSC-04
        </text>
      </g>
      <rect x="390" y="45" width="42" height="12" rx="3" fill="#0c8075" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g
          key={i}
          transform={
            "translate(" +
            (329 + (i % 3) * 43) +
            " " +
            (92 + Math.floor(i / 3) * 51) +
            ")"
          }
        >
          <circle cy="3" r="16" fill="#64838e" />
          <circle r="15" fill="#e6eeef" />
          <path
            d="M0 -13v8"
            transform={"rotate(" + i * 36 + ")"}
            stroke="#193a4c"
            strokeWidth="3"
          />
        </g>
      ))}
      {[0, 1, 2, 3].map((i) => (
        <g key={i} transform={"translate(" + (322 + i * 33) + " 198)"}>
          <circle
            r="12"
            fill="#294454"
            stroke={["#f6b952", "#55d3ba", "#eb926e", "#587e97"][i]}
            strokeWidth="4"
          />
          <circle r="6" fill="#0c2333" stroke="#d6e0e3" strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}
export function Login({ onSuccess }: { onSuccess: () => void }) {
  const mobile = client === "phone";
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [show, toggle] = useState(false);
  return (
    <main className="login">
      <section>
        <Brand />
        <div className="intro">
          <small>Universiti Malaya</small>
          <h1>{mobile ? "My work" : "Lab maintenance"}</h1>
          <p>
            {mobile
              ? "Review your work orders and deadlines."
              : "Plan service, assign technicians and track equipment restrictions."}
          </p>
          <Scope />
        </div>
        <footer>Equipment &amp; Facilities · F3 Schedule Tasks</footer>
      </section>
      <article>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            const form = new FormData(e.currentTarget);
            try {
              await signIn(
                String(form.get("email")).trim(),
                String(form.get("password")),
              );
              onSuccess();
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <small>
            {mobile ? "Technician" : "Lab manager"} · Electronics Lab
          </small>
          <h1>Sign in</h1>
          <p>
            {mobile
              ? "Sign in with your technician account."
              : client === "events"
                ? "Use a manager account to open Events."
                : "Sign in with your manager account."}
          </p>
          <label>
            Email address
            <input
              required
              name="email"
              maxLength={160}
              type="email"
              autoComplete="username"
              placeholder="name@labwork.test"
            />
          </label>
          <label htmlFor="lab-password">Password</label>
          <div className="pass">
            <input
              required
              id="lab-password"
              name="password"
              maxLength={72}
              type={show ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
            />
            <button
              type="button"
              className="icon"
              aria-label={show ? "Hide password" : "Show password"}
              onClick={() => toggle(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
            <ArrowRight />
          </button>
          <p className="fine">
            {import.meta.env.MODE === "sandbox"
              ? "Local teaching lab"
              : "Shared teaching lab"}{" "}
            · Use the demo accounts in the README or report.
          </p>
        </form>
      </article>
    </main>
  );
}
