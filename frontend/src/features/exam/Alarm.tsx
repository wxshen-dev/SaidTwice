export function Alarm() {
  return (
    <svg
      className="alarm"
      viewBox="0 0 334 218"
      aria-hidden="true"
      fill="none"
      stroke="var(--action)"
      strokeWidth="2.6"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <pattern
          id="hatches"
          patternUnits="userSpaceOnUse"
          width="5"
          height="4"
          patternTransform="rotate(30)"
        >
          <path d="M0 0v4" opacity=".45" strokeWidth="1.4" />
        </pattern>
        <path
          id="star"
          d="M0 -15 Q1 -2 12 0 Q1 2 0 15 Q-2 1 -12 0 Q-1 -2 0 -15"
        />
      </defs>
      <g strokeWidth="1.5" opacity=".54">
        <path d="M34 193q138-1 249 0M26 197q77 3 141 0M106 201l121-2M256 198l51-2M19 192h8" />
      </g>
      <g transform="rotate(-3 156 183)">
        <path
          fill="var(--wash-blue)"
          d="M231 158l-164-1q-15 0-16 15q-1 15 14 16l162 2 28-14-1-24z"
        />
        <path
          fill="var(--lane-blue)"
          d="M78 158q-11 13-2 30H64q-15-2-13-17q1-13 16-14z"
        />
        <path
          fill="var(--paper)"
          d="M217 162l36-10q-4 11 0 21l-35 14q-5-13-1-25z"
        />
        <path
          d="M61 161l150 2M87 182l117 1M215 160q-8 10-3 26M229 164l21-8m-28 19 30-11m-24 13 17-7"
          strokeWidth="1.2"
        />
        <path
          d="M92 159q-8 11-4 27m12-26q-8 11-4 26"
          stroke="var(--paper)"
          strokeWidth="3"
        />
      </g>
      <g transform="rotate(3 158 152)">
        <path
          fill="var(--wash-mint)"
          d="M80 135l34-12 137 1q13 4 9 17l-11 18-164 1q-8-11-5-25z"
        />
        <path
          fill="var(--paper)"
          d="M80 138l147 1q5 11 0 18l-148 1q-4-9 1-20z"
        />
        <path
          fill="var(--success)"
          d="M226 135l27-12q16 4 8 23l-27 14h-9q7-13 1-25z"
        />
        <path
          d="M83 143h129M92 147l85 1m-64 6h108m13-14 18-10"
          strokeWidth="1.25"
        />
        <path fill="var(--highlight-active)" d="M105 147l19 1-2 27-9-6-10 8z" />
      </g>
      <g transform="rotate(-8 161 88)">
        <path
          d="M129 124l-7 13 12-1 6-11m46-1 6 14 10-1-6-18M156 26v-9l12-1v10M120 46l-8-9m93 11 9-9"
          fill="var(--action)"
        />
        <path d="M134 34Q162 0 193 34" strokeWidth="3" />
        <path
          d="M98 45Q91 14 125 17l6 6-33 26zM190 22q29-18 37 18l-4 5-34-20z"
          fill="var(--highlight-active)"
        />
        <path d="M98 40l26-21m71 1 28 18m-120-8 8-6" strokeWidth="1.3" />
        <circle cx="164" cy="79" r="56" fill="var(--line-pencil)" />
        <ellipse
          cx="160"
          cy="78"
          rx="55"
          ry="56"
          fill="var(--highlight-active)"
        />
        <path
          d="M114 105q53 64 97-5-17 37-51 34-29 0-46-29Z"
          fill="url(#hatches)"
          strokeWidth="1"
        />
        <circle cx="160" cy="78" r="45" fill="var(--paper)" />
        <path d="M120 92q-11-27 11-45 24-23 53-5" strokeWidth="1.15" />
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            transform={"rotate(" + i * 30 + " 160 78)"}
            d={"M160 39v" + (i % 3 === 0 ? 7 : 3)}
            strokeWidth={i % 3 === 0 ? 3.1 : 1.9}
          />
        ))}
        <path d="M140 61L160 78l28-18" strokeWidth="4.6" />
        <path d="M168 102l-11-34" stroke="var(--warning)" strokeWidth="2" />
        <circle cx="160" cy="78" r="4" fill="var(--wash-ochre)" />
      </g>
      <g transform="rotate(-36 263 156)">
        <path
          d="M197 156l25-8 92 1q7 6 0 16l-93-1z"
          fill="var(--highlight-active)"
        />
        <path d="M221 163l-24-7 24-8-2 6 4 2z" fill="var(--folder)" />
        <path d="M206 153l1 6-10-3Z" fill="var(--ink)" />
        <path d="M300 148l15 1q7 7 0 16h-15z" fill="var(--wash-rose)" />
        <path d="M291 149h9v16l-9-1z" fill="var(--paper-shade)" />
        <path d="M223 155l67 1m-67 4 63 1M295 151v10" strokeWidth="1.4" />
      </g>
      <use href="#star" x="54" y="82" fill="var(--highlight-active)" />
      <use href="#star" x="266" y="64" fill="var(--wash-mint)" />
      <path d="M68 47l14 8M82 34l10 11M58 61l15 2m205 26 2 8m-4-4 8-1M42 115l5-6m-7 1 8 5M240 29l11-10m-6 20 16-5" />
    </svg>
  );
}
