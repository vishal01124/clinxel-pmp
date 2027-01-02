export const questions = [
  [
    'How was your energy today?',
    'आज आपकी ऊर्जा कैसी थी?',
    'આજે તમારી ઊર્જા કેવી હતી?',
  ],
  [
    'How was your sleep last night?',
    'कल रात आपकी नींद कैसी थी?',
    'ગઈ રાત્રે તમારી ઊંઘ કેવી હતી?',
  ],
  [
    'How was your ability to do your usual activities today?',
    'आज रोज़मर्रा के काम करने की आपकी क्षमता कैसी थी?',
    'આજે રોજિંદાં કામ કરવાની તમારી ક્ષમતા કેવી હતી?',
  ],
];
export const options = [
  ['Very poor', 'Poor', 'Fair', 'Good', 'Very good'],
  ['बहुत खराब', 'खराब', 'ठीक', 'अच्छी', 'बहुत अच्छी'],
  ['ખૂબ નબળી', 'નબળી', 'ઠીક', 'સારી', 'ખૂબ સારી'],
];
export type Entry = {
  answers: number[];
  submitted?: string;
  reviewed?: string;
};
export function complete(a: number[]) {
  return (
    a.length === questions.length &&
    questions.every(
      (_, i) => Number.isInteger(a[i]) && a[i] >= 0 && a[i] < options[0].length,
    )
  );
}
export function schedule(now: Date) {
  return [0, 7, 14].map((offset, i) => {
    const d = new Date(now);
    d.setUTCDate(now.getUTCDate() + offset);
    return {
      id: 'D' + offset,
      date: d.toISOString().slice(0, 10),
      label: ['Today', 'Week 1', 'Week 2'][i],
    };
  });
}
export function submit(e: Entry, due: string, now: Date): Entry {
  if (
    e.submitted ||
    !complete(e.answers) ||
    due !== now.toISOString().slice(0, 10)
  )
    return e;
  return { answers: [...e.answers], submitted: now.toISOString() };
}
