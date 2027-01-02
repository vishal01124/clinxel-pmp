import React, { useState } from 'react';
import { ClipboardCheck, CalendarDays, ArrowRight } from 'lucide-react';
import {
  questions,
  options,
  schedule,
  complete,
  submit,
  type Entry,
} from '../lib/epro36';
const button =
  'px-4 py-2 rounded-lg text-sm font-semibold border disabled:opacity-50';
const primary = button + ' bg-teal-700 text-white';
const translations = [
  [
    'Daily check-in',
    'Review answers',
    'Edit answers',
    'Submit demo',
    'Submitted',
    'Draft in memory',
    'No answers yet',
    'Upcoming',
    'Today',
    'Week 1',
    'Week 2',
    'Demo only. Use fictional answers. No one monitors this form.',
  ],
  [
    'दैनिक प्रश्नावली',
    'उत्तर जाँचें',
    'उत्तर बदलें',
    'डेमो जमा करें',
    'जमा हुआ',
    'अस्थायी ड्राफ़्ट',
    'कोई उत्तर नहीं',
    'आगामी',
    'आज',
    'पहला सप्ताह',
    'दूसरा सप्ताह',
    'सिर्फ़ डेमो। काल्पनिक उत्तर दें। इस फ़ॉर्म की निगरानी नहीं होती।',
  ],
  [
    'દૈનિક પ્રશ્નાવલી',
    'જવાબો તપાસો',
    'જવાબો બદલો',
    'ડેમો મોકલો',
    'મોકલ્યું',
    'કામચલાઉ ડ્રાફ્ટ',
    'કોઈ જવાબ નથી',
    'આગામી',
    'આજે',
    'પહેલું અઠવાડિયું',
    'બીજું અઠવાડિયું',
    'માત્ર ડેમો. કાલ્પનિક જવાબો આપો. આ ફોર્મનું નિરીક્ષણ થતું નથી.',
  ],
];
export default function Epro36() {
  const [lang, language] = useState(0),
    [staff, view] = useState(false),
    [person, choose] = useState('DEMO-01');
  const [records, setRecords] = useState<Record<string, Entry>>({}),
    [review, preview] = useState(false);
  const [days] = useState(() => schedule(new Date()));
  const t = translations[lang],
    day = days[0],
    expired = day.date !== new Date().toISOString().slice(0, 10);
  const people = ['DEMO-01', 'DEMO-02'],
    entry = records[person] ?? { answers: questions.map(() => -1) };
  const count = entry.answers.filter((n) => n >= 0).length;
  function update(key: string, e: Entry) {
    setRecords((prev) => ({ ...prev, [key]: e }));
  }
  const submitted = people.filter((id) => records[id]?.submitted);
  function responses(e: Entry, l: number) {
    return (
      <dl className="divide-y">
        {questions.map((q, i) => (
          <div key={i} className="flex justify-between gap-4 py-3 text-sm">
            <dt>{q[l]}</dt>
            <dd className="font-semibold">{options[l][e.answers[i]]}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs font-bold text-teal-700">VILOKZENT · V3.6</p>
          <h2 className="font-bold text-2xl">Patient portal · ePRO</h2>
        </div>
        {['Patient preview', 'Site review'].map((label, i) => (
          <button
            key={label}
            aria-pressed={staff === !!i}
            className={staff === !!i ? primary : button}
            onClick={() => {
              view(!!i);
              preview(false);
            }}
          >
            {label}
          </button>
        ))}
        <button
          className={button}
          onClick={() => {
            if (
              confirm('Clear both fictional profiles and restart this demo?')
            ) {
              setRecords({});
              preview(false);
              choose(people[0]);
              view(false);
            }
          }}
        >
          Reset demo
        </button>
      </header>
      <p className="bg-amber-50 text-amber-800 p-3 rounded-xl text-sm">
        Simulation only · Fictional profiles and unvalidated sample questions.
        Nothing is sent to a study team. Leaving this module clears all
        responses.
      </p>
      {staff ? (
        <section className="bg-white p-5 rounded-xl border space-y-4">
          <h3 className="font-bold text-lg">
            Submitted check-ins · {submitted.length} / {people.length}
          </h3>
          {!submitted.length && (
            <p>No submissions yet. Drafts stay in the patient preview.</p>
          )}
          {submitted.map((id) => {
            const e = records[id];
            return (
              <article key={id} className="border rounded-xl p-4">
                <strong>{id}</strong> · {day.id} · {e.submitted}
                {responses(e, 0)}
                {e.reviewed ? (
                  <p>Reviewed · {e.reviewed}</p>
                ) : (
                  <button
                    className={primary}
                    onClick={() =>
                      update(id, { ...e, reviewed: new Date().toISOString() })
                    }
                  >
                    Mark reviewed
                  </button>
                )}
              </article>
            );
          })}
        </section>
      ) : (
        <div className="grid grid-cols-3 gap-5" lang={['en', 'hi', 'gu'][lang]}>
          <aside className="bg-white border rounded-2xl p-5 space-y-5">
            <label className="block text-sm font-semibold">
              Demo profile
              <select
                className="w-full border rounded-lg p-2 mt-2"
                value={person}
                onChange={(ev) => {
                  choose(ev.target.value);
                  preview(false);
                }}
              >
                {people.map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CalendarDays size={18} />
              Schedule · UTC
            </div>
            {days.map((d, i) => (
              <div key={d.id} className="border-t pt-3">
                <div className="flex justify-between gap-2">
                  <strong>{t[8 + i]}</strong>
                  <span className="text-sm">{d.date}</span>
                </div>
                <p className="text-sm text-slate-500">
                  {i ? t[7] : entry.submitted ? t[4] : count ? t[5] : t[6]}
                </p>
              </div>
            ))}
          </aside>
          <article className="col-span-2 bg-white border rounded-2xl p-6 space-y-5">
            <div className="flex gap-3 items-center">
              <ClipboardCheck size={23} />
              <h3 className="font-bold text-xl mr-auto">
                {entry.submitted ? t[4] : review ? t[1] : t[0]}
              </h3>
              <select
                className="border p-2 rounded-lg"
                aria-label="Language"
                value={lang}
                onChange={(ev) => language(Number(ev.target.value))}
              >
                <option value={0}>English</option>
                <option value={1}>हिन्दी</option>
                <option value={2}>ગુજરાતી</option>
              </select>
            </div>
            <p className="text-sm">{t[11]}</p>
            {entry.submitted ? (
              <>
                <p role="status">
                  {person} · {entry.submitted}
                </p>
                {responses(entry, lang)}
              </>
            ) : expired ? (
              <p role="alert">Day changed. Reload to start a new simulation.</p>
            ) : review ? (
              <>
                {responses(entry, lang)}
                <div className="flex gap-3">
                  <button className={button} onClick={() => preview(false)}>
                    {t[2]}
                  </button>
                  <button
                    className={primary}
                    onClick={() => {
                      update(person, submit(entry, day.date, new Date()));
                      preview(false);
                    }}
                  >
                    {t[3]}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <progress
                    className="w-full"
                    value={count}
                    max={questions.length}
                  />
                  <span>
                    {count}/{questions.length}
                  </span>
                </div>
                {questions.map((q, i) => (
                  <fieldset key={i}>
                    <legend className="mb-2 font-semibold">
                      {i + 1}. {q[lang]}
                    </legend>
                    <div className="flex gap-2 flex-wrap">
                      {options[lang].map((label, n) => (
                        <label
                          key={n}
                          className={
                            (entry.answers[i] === n
                              ? 'bg-teal-50 border-teal-600 '
                              : '') +
                            'cursor-pointer border rounded-lg px-3 py-2 text-sm'
                          }
                        >
                          <input
                            type="radio"
                            name={'item' + i}
                            checked={entry.answers[i] === n}
                            onChange={() =>
                              update(person, {
                                answers: entry.answers.map((v, j) =>
                                  j === i ? n : v,
                                ),
                              })
                            }
                          />{' '}
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
                <button
                  disabled={!complete(entry.answers)}
                  className={primary + ' flex items-center gap-2'}
                  onClick={() => preview(true)}
                >
                  {t[1]} <ArrowRight size={16} />
                </button>
              </>
            )}
          </article>
        </div>
      )}
    </section>
  );
}
