export const BRIGHT_MEMORIES = [
  "your romantic date",
  "Helping A Stranger",
  "Building A Fort",
  "your Best Present",
  "your Favorite Hobby",
  "your Favorite Trip",
  "your Happy Food",
  "your Favorite Song",
  "your Dream Job",
  "your Uncontrolable laughter",
] as const;

export const DARK_MEMORIES = [
  "your Bad Break Up",
  "your Loss Of A Beloved",
  "your Insecurities",
  "your Health Issues",
  "your Money Issues",
  "your Hurtful Rejection",
  "your Wrong Choice",
  "your Addiction",
  "your Loneliness",
  "your moment of Humiliation",
] as const;

export const EXPANSION_BRIGHT_MEMORIES = [
  "Stargazing On A Clear Night",
  "Overcoming A Hard Exam",
  "your First Paycheck",
  "A Long Talk Until Dawn",
  "Forgiving Yourself",
] as const;

export const EXPANSION_DARK_MEMORIES = [
  "your Imposter Syndrome",
  "your Unspoken Regret",
  "your Betrayed Trust",
  "your Missed Goodbye",
  "your Burnout",
] as const;

export const ALL_BRIGHT_MEMORIES = [...BRIGHT_MEMORIES, ...EXPANSION_BRIGHT_MEMORIES] as const;
export const ALL_DARK_MEMORIES = [...DARK_MEMORIES, ...EXPANSION_DARK_MEMORIES] as const;
