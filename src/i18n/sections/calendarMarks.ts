export type CalendarMarksText = {
  holidayNames: Record<string, string>;
  memorialNames: Record<string, string>;
  solarTermNames: readonly string[];
  lunar: (day: number, name: string) => string;
  off: string;
  work: string;
  offLabel: string;
  workLabel: string;
  separator: string;
};

export const zhCN: CalendarMarksText = {
  /** 节日名，键与 holidays.ts 里的 `name` 对应。两字，正好放进一格。 */
  holidayNames: {
    newYear: "元旦",
    springFestival: "春节",
    qingming: "清明",
    labour: "劳动",
    dragonBoat: "端午",
    midAutumn: "中秋",
    nationalDay: "国庆",
  },

  /** 不放假的纪念日，键与 memorials.ts 里的值对应。一律两字，窄面板的格子里才放得下。 */
  memorialNames: {
    policeDay: "警察",
    leiFengDay: "雷锋",
    womensDay: "妇女",
    arborDay: "植树",
    consumerDay: "消费",
    earthDay: "地球",
    youthDay: "青年",
    disasterDay: "防灾",
    childrensDay: "儿童",
    environmentDay: "环境",
    partyDay: "建党",
    armyDay: "建军",
    victoryDay: "抗战",
    teachersDay: "教师",
    constitutionDay: "宪法",
    memorialDay: "公祭",
  },

  /** 按「小寒」到「冬至」排列。 */
  solarTermNames: [
    "小寒", "大寒", "立春", "雨水", "惊蛰", "春分", "清明", "谷雨",
    "立夏", "小满", "芒种", "夏至", "小暑", "大暑", "立秋", "处暑",
    "白露", "秋分", "寒露", "霜降", "立冬", "小雪", "大雪", "冬至",
  ],
  lunar: (_, name) => name,
  off: "休",
  work: "班",
  offLabel: "休息日",
  workLabel: "调休上班",
  separator: "，",
};

export const en: CalendarMarksText = {
  holidayNames: {
    newYear: "New Year", springFestival: "Spring Festival", qingming: "Qingming",
    labour: "Labour Day", dragonBoat: "Dragon Boat Festival", midAutumn: "Mid-Autumn Festival",
    nationalDay: "National Day",
  },
  memorialNames: {
    policeDay: "Police Day", leiFengDay: "Lei Feng Day", womensDay: "Women's Day",
    arborDay: "Arbor Day", consumerDay: "Consumer Rights Day", earthDay: "Earth Day",
    youthDay: "Youth Day", disasterDay: "Disaster Prevention Day", childrensDay: "Children’s Day",
    environmentDay: "Environment Day", partyDay: "CPC Founding Day", armyDay: "Army Day",
    victoryDay: "Victory Day", teachersDay: "Teachers’ Day", constitutionDay: "Constitution Day",
    memorialDay: "National Memorial Day",
  },
  solarTermNames: [
    "Minor Cold", "Major Cold", "Start of Spring", "Rain Water", "Awakening of Insects", "Spring Equinox",
    "Pure Brightness", "Grain Rain", "Start of Summer", "Grain Buds", "Grain in Ear", "Summer Solstice",
    "Minor Heat", "Major Heat", "Start of Autumn", "End of Heat", "White Dew", "Autumn Equinox",
    "Cold Dew", "Frost Descent", "Start of Winter", "Minor Snow", "Major Snow", "Winter Solstice",
  ],
  lunar: (day) => `Lunar ${day}`,
  off: "R",
  work: "W",
  offLabel: "Rest day",
  workLabel: "Make-up workday",
  separator: ", ",
};

export const es: CalendarMarksText = {
  holidayNames: {
    newYear: "Año Nuevo", springFestival: "Fiesta de la Primavera", qingming: "Qingming",
    labour: "Día del Trabajo", dragonBoat: "Fiesta del Bote del Dragón", midAutumn: "Fiesta del Medio Otoño",
    nationalDay: "Día Nacional",
  },
  memorialNames: {
    policeDay: "Día de la Policía", leiFengDay: "Día de Lei Feng", womensDay: "Día de la Mujer",
    arborDay: "Día del Árbol", consumerDay: "Día del Consumidor", earthDay: "Día de la Tierra",
    youthDay: "Día de la Juventud", disasterDay: "Día de Prevención de Desastres", childrensDay: "Día del Niño",
    environmentDay: "Día del Ambiente", partyDay: "Fundación del PCCh", armyDay: "Día del Ejército",
    victoryDay: "Día de la Victoria", teachersDay: "Día del Maestro", constitutionDay: "Día de la Constitución",
    memorialDay: "Día Nacional de Conmemoración",
  },
  solarTermNames: [
    "Frío Menor", "Frío Mayor", "Inicio de la Primavera", "Agua de Lluvia", "Despertar de los Insectos", "Equinoccio de Primavera",
    "Claridad Pura", "Lluvia de Granos", "Inicio del Verano", "Granos Llenos", "Granos en Espiga", "Solsticio de Verano",
    "Calor Menor", "Calor Mayor", "Inicio del Otoño", "Fin del Calor", "Rocío Blanco", "Equinoccio de Otoño",
    "Rocío Frío", "Descenso de la Escarcha", "Inicio del Invierno", "Nieve Menor", "Nieve Mayor", "Solsticio de Invierno",
  ],
  lunar: (day) => `Día lunar ${day}`,
  off: "L",
  work: "T",
  offLabel: "Día libre",
  workLabel: "Día laboral de reposición",
  separator: ", ",
};
