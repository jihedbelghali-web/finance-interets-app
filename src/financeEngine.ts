/**
 * Moteur de calcul propre et autonome pour le Compte Courant (DT, 3 décimales).
 * Toutes les dates sont strictement au format "jj/mm/aaaa".
 */

export type Direction = 'credit' | 'debit';
export type DebitRateMode = 'fixed' | 'variable';
export type EndDateMode = 'today' | 'fixed';

export interface Operation {
  id: string;
  opDate: string; // jj/mm/aaaa
  valueDate: string; // jj/mm/aaaa
  label: string;
  type: Direction;
  amount: number;
}

export interface ClientAccount {
  id: string;
  name: string;
  initialAmount: number;
  initialType: Direction;
  initialDate: string; // jj/mm/aaaa (Date de valeur = Date d'opération pour le solde initial)
  bankDays: number; // Jours de banque (1 par défaut)
  debitRateMode?: DebitRateMode; // 'fixed' par défaut, ou 'variable' (TMM mensuel + marge)
  debitRate: number; // % (mode fixe)
  tmmMargin?: number; // % (marge fixe en mode variable)
  monthlyTmm?: Record<string, number>; // { 'YYYY-MM': tmm% } en mode variable
  creditRate: number; // %
  cpfdRate: number; // %
  movementCommissionRate: number; // %
  endDateMode?: EndDateMode; // 'today' par défaut, ou 'fixed' (date d'arrêté fixe)
  customEndDate?: string | null; // jj/mm/aaaa si endDateMode === 'fixed'
  isClosed: boolean;
  closeDate: string | null; // jj/mm/aaaa si clôturé
  operations: Operation[];
}

export interface ComputedRow {
  rowKey: string;
  isOpening: boolean;
  isMonthSplit: boolean;
  opId: string | null;
  opDate: string;
  valueDate: string;
  endDate: string;
  label: string;
  type: Direction;
  amount: number;
  signedBalance: number;
  days: number;
  appliedRate: number;
  nombreCrediteur: number;
  nombreDebiteur: number;
  rowInterest: number; // + crédit, - débit
}

export interface MonthlyPFD {
  yearMonth: string; // YYYY-MM
  label: string;
  maxDebit: number;
  cpfd: number;
}

export interface AccountStatement {
  valid: boolean;
  error?: string;
  endDate: string; // jj/mm/aaaa (arrêté provisoire ou date de clôture)
  rows: ComputedRow[];
  totalDays: number;
  totalDebitMovements: number;
  soldeBrut: number; // Solde instantané avant agios/intérêts
  sumNombresCrediteurs: number;
  sumNombresDebiteurs: number;
  interetsCrediteurs: number;
  interetsDebiteurs: number;
  monthlyPFDs: MonthlyPFD[];
  cpfdBase: number;
  cpfdAmount: number;
  commissionMouvement: number;
  commissionsHT: number;
  tvaAmount: number; // 18% sur la commission de mouvement (selon le cours)
  totalAgiosTTC: number;
  coutReelDecouvert: number; // (Total Agios TTC * 365) / sumNombresDebiteurs (base 365 j selon le cours)
  soldeNetFinal: number; // Solde Brut + Intérêts Créditeurs - Total Agios TTC
}

export const TVA_RATE = 18;
export const STORAGE_KEY = 'bank_app_v2';

/** Convertit toute saisie (virgule ou point) en nombre sûr (0 si vide ou NaN). */
export function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val
      .trim()
      .replace(/[\s\u00A0\u202F]/g, '')
      .replace(/,/g, '.');
    if (!cleaned || cleaned === '-' || cleaned === '.') return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** Formate en Dinars Tunisiens à 3 décimales (millimes). */
export function formatDT(val: number, withSymbol = true): string {
  const safe = toNumber(val);
  const str = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(safe);
  return withSymbol ? `${str} DT` : str;
}

export function formatNum(val: number, decimals = 2): string {
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(toNumber(val));
}

export function formatPct(val: number, decimals = 2): string {
  return `${formatNum(val, decimals)} %`;
}

/** Convertit "jj/mm/aaaa" (ou "j/m/aaaa") en Date locale valide, ou null si invalide. */
export function parseDateFR(str: string | null | undefined): Date | null {
  if (!str || typeof str !== 'string') return null;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
    return null;
  }
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null;
  }
  return dt;
}

/** Formate une Date ou une chaîne "jj/mm/aaaa" en "jj/mm/aaaa" strict avec zéros. */
export function formatDateFR(input: Date | string | null | undefined): string {
  if (!input) return '';
  const dt = input instanceof Date ? input : parseDateFR(input);
  if (!dt || Number.isNaN(dt.getTime())) return typeof input === 'string' ? input : '';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${dt.getFullYear()}`;
}

/** Masque de saisie automatique jj/mm/aaaa (insère les "/" au fur et à mesure). */
export function maskDateFR(raw: string, prev: string): string {
  if (raw.length < prev.length && prev.endsWith('/') && raw === prev.slice(0, -1)) {
    return raw.slice(0, -1);
  }
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** Ajoute ou retranche `deltaDays` jours calendaires à une date "jj/mm/aaaa". */
export function addDaysFR(dateFR: string, deltaDays: number): string {
  const dt = parseDateFR(dateFR);
  if (!dt) return '';
  const copy = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + deltaDays);
  return formatDateFR(copy);
}

/** Calcule automatiquement la Date de valeur d'une opération (Crédit = +j, Débit = -j). */
export function computeValueDateFR(opDateFR: string, type: Direction, bankDays: number): string {
  const days = Math.max(0, Math.round(toNumber(bankDays)));
  return addDaysFR(opDateFR, type === 'credit' ? days : -days);
}

/** Différence exacte en jours calendaires entre deux dates "jj/mm/aaaa". */
export function diffDaysFR(startFR: string, endFR: string): number {
  const d1 = parseDateFR(startFR);
  const d2 = parseDateFR(endFR);
  if (!d1 || !d2) return 0;
  return Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

/** Retourne la date d'aujourd'hui au format strict "jj/mm/aaaa". */
export function getTodayFR(): string {
  return formatDateFR(new Date());
}

/** Liste tous les mois civils (YYYY-MM + libellé) entre deux dates "jj/mm/aaaa". */
export function listMonthsBetweenFR(
  startFR: string,
  endFR: string
): { yearMonth: string; label: string }[] {
  const start = parseDateFR(startFR);
  const end = parseDateFR(endFR);
  if (!start) return [];
  const effectiveEnd = end && end.getTime() >= start.getTime() ? end : start;

  const list: { yearMonth: string; label: string }[] = [];
  let y = start.getFullYear();
  let m = start.getMonth();
  const endY = effectiveEnd.getFullYear();
  const endM = effectiveEnd.getMonth();

  while (y < endY || (y === endY && m <= endM)) {
    const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
    list.push({ yearMonth: ym, label: formatMonthLongFR(ym) });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
    if (list.length >= 24) break;
  }
  return list;
}

interface MonthSegment {
  yearMonth: string;
  startFR: string;
  endFR: string;
  days: number;
}

function splitIntervalByMonth(startFR: string, endFR: string): MonthSegment[] {
  const start = parseDateFR(startFR);
  const end = parseDateFR(endFR);
  if (!start || !end || end.getTime() <= start.getTime()) return [];

  const result: MonthSegment[] = [];
  let cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());

  while (cursor.getTime() < end.getTime()) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const nextMonth = new Date(y, m + 1, 1);
    const segEnd = nextMonth.getTime() < end.getTime() ? nextMonth : end;
    const days = Math.round((segEnd.getTime() - cursor.getTime()) / (1000 * 60 * 60 * 24));
    if (days > 0) {
      result.push({
        yearMonth: `${y}-${String(m + 1).padStart(2, '0')}`,
        startFR: formatDateFR(cursor),
        endFR: formatDateFR(segEnd),
        days,
      });
    }
    cursor = segEnd;
  }
  return result;
}

function formatMonthFR(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const txt = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1)
  );
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function formatMonthLongFR(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const txt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(
    new Date(y, m - 1, 1)
  );
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function getDebitRateForMonth(client: ClientAccount, yearMonth: string): number {
  if (client.debitRateMode !== 'variable') {
    return Math.max(0, toNumber(client.debitRate));
  }
  const margin = Math.max(0, toNumber(client.tmmMargin));
  const tmm = Math.max(0, toNumber(client.monthlyTmm?.[yearMonth]));
  return tmm + margin;
}

/** Moteur principal : calcule l'Échelle d'Intérêts (avec découpage fin de mois si TMM variable), CPFD mensuelle, TVA 18 % et Solde Net Final. */
export function computeAccountStatement(client: ClientAccount): AccountStatement {
  const initDt = parseDateFR(client.initialDate);
  const initialAmount = Math.abs(toNumber(client.initialAmount));
  const creditRate = Math.max(0, toNumber(client.creditRate));
  const cpfdRate = Math.max(0, toNumber(client.cpfdRate));
  const movRate = Math.max(0, toNumber(client.movementCommissionRate));
  const isVariable = client.debitRateMode === 'variable';

  const validOps = (client.operations || [])
    .map((op, idx) => ({
      ...op,
      safeAmount: Math.abs(toNumber(op.amount)),
      valDt: parseDateFR(op.valueDate),
      opDt: parseDateFR(op.opDate),
      _idx: idx,
    }))
    .filter((op) => op.safeAmount > 0 && op.valDt !== null);

  if (!initDt) {
    return {
      valid: false,
      error: 'Date du solde initial invalide (format attendu : jj/mm/aaaa).',
      endDate: '',
      rows: [],
      totalDays: 0,
      totalDebitMovements: 0,
      soldeBrut: 0,
      sumNombresCrediteurs: 0,
      sumNombresDebiteurs: 0,
      interetsCrediteurs: 0,
      interetsDebiteurs: 0,
      monthlyPFDs: [],
      cpfdBase: 0,
      cpfdAmount: 0,
      commissionMouvement: 0,
      commissionsHT: 0,
      tvaAmount: 0,
      totalAgiosTTC: 0,
      coutReelDecouvert: 0,
      soldeNetFinal: 0,
    };
  }

  // Date d'arrêté :
  // 1) si compte clôturé -> closeDate
  // 2) sinon si mode date d'arrêté fixe -> customEndDate
  // 3) sinon -> date d'aujourd'hui
  const isFixedEnd =
    !client.isClosed &&
    client.endDateMode === 'fixed' &&
    Boolean(client.customEndDate && parseDateFR(client.customEndDate));

  const endDate =
    client.isClosed && client.closeDate && parseDateFR(client.closeDate)
      ? formatDateFR(client.closeDate)
      : isFixedEnd
      ? formatDateFR(client.customEndDate)
      : getTodayFR();

  const endDt = parseDateFR(endDate)!;
  if ((client.isClosed || isFixedEnd) && endDt.getTime() < initDt.getTime()) {
    return {
      valid: false,
      error: "La date d'arrêté doit être postérieure ou égale à la date du solde initial.",
      endDate,
      rows: [],
      totalDays: 0,
      totalDebitMovements: 0,
      soldeBrut: 0,
      sumNombresCrediteurs: 0,
      sumNombresDebiteurs: 0,
      interetsCrediteurs: 0,
      interetsDebiteurs: 0,
      monthlyPFDs: [],
      cpfdBase: 0,
      cpfdAmount: 0,
      commissionMouvement: 0,
      commissionsHT: 0,
      tvaAmount: 0,
      totalAgiosTTC: 0,
      coutReelDecouvert: 0,
      soldeNetFinal: 0,
    };
  }

  // Tri chronologique par Date de valeur (puis Date d'opération)
  const sortedOps = validOps
    .filter((op) => (!(client.isClosed || isFixedEnd) ? true : op.valDt!.getTime() <= endDt.getTime()))
    .sort((a, b) => {
      const diffVal = a.valDt!.getTime() - b.valDt!.getTime();
      if (diffVal !== 0) return diffVal;
      const diffOp = (a.opDt?.getTime() ?? 0) - (b.opDt?.getTime() ?? 0);
      if (diffOp !== 0) return diffOp;
      return a._idx - b._idx;
    });

  const signedInitial = client.initialType === 'credit' ? initialAmount : -initialAmount;
  let runningBalance = signedInitial;

  const rawRows: {
    rowKey: string;
    isOpening: boolean;
    opId: string | null;
    opDate: string;
    valueDate: string;
    label: string;
    type: Direction;
    amount: number;
    signedBalance: number;
  }[] = [
    {
      rowKey: `init-${client.id}`,
      isOpening: true,
      opId: null,
      opDate: formatDateFR(initDt),
      valueDate: formatDateFR(initDt),
      label: 'Solde initial',
      type: client.initialType,
      amount: initialAmount,
      signedBalance: runningBalance,
    },
  ];

  for (const op of sortedOps) {
    runningBalance += op.type === 'credit' ? op.safeAmount : -op.safeAmount;
    rawRows.push({
      rowKey: op.id,
      isOpening: false,
      opId: op.id,
      opDate: formatDateFR(op.opDate),
      valueDate: formatDateFR(op.valDt!),
      label: op.label || (op.type === 'credit' ? 'Crédit' : 'Débit'),
      type: op.type,
      amount: op.safeAmount,
      signedBalance: runningBalance,
    });
  }

  let totalDays = 0;
  let totalDebitMovements = 0;
  let sumNombresCrediteurs = 0;
  let sumNombresDebiteurs = 0;
  let interetsDebiteurs = 0;
  let interetsCrediteurs = 0;
  const monthlyOverdraftMap = new Map<string, number>();

  const rows: ComputedRow[] = [];

  for (let idx = 0; idx < rawRows.length; idx++) {
    const r = rawRows[idx];
    const nextDate = idx < rawRows.length - 1 ? rawRows[idx + 1].valueDate : endDate;
    const totalRowDays = Math.max(0, diffDaysFR(r.valueDate, nextDate));

    if (!r.isOpening && r.type === 'debit') {
      totalDebitMovements += r.amount;
    }

    const absBal = Math.abs(r.signedBalance);
    const debitBal = r.signedBalance < 0 ? absBal : 0;
    const creditBal = r.signedBalance > 0 ? absBal : 0;
    const segs = splitIntervalByMonth(r.valueDate, nextDate);

    // Plus fort découvert par mois calendaire
    for (const seg of segs) {
      const prev = monthlyOverdraftMap.get(seg.yearMonth) ?? 0;
      if (debitBal > prev) monthlyOverdraftMap.set(seg.yearMonth, debitBal);
      else if (!monthlyOverdraftMap.has(seg.yearMonth)) monthlyOverdraftMap.set(seg.yearMonth, 0);
    }

    // En mode variable, si l'intervalle traverse plusieurs mois civils, découper en sous-lignes mensuelles
    if (isVariable && segs.length > 1) {
      segs.forEach((seg, segIdx) => {
        const appliedRate =
          r.signedBalance < 0
            ? getDebitRateForMonth(client, seg.yearMonth)
            : r.signedBalance > 0
            ? creditRate
            : 0;
        const nombreDebiteur = (debitBal * seg.days) / 100;
        const nombreCrediteur = (creditBal * seg.days) / 100;
        const rowDebInt = (nombreDebiteur * appliedRate) / 360;
        const rowCredInt = (nombreCrediteur * creditRate) / 360;
        const rowInterest = r.signedBalance < 0 ? -rowDebInt : rowCredInt;

        totalDays += seg.days;
        sumNombresDebiteurs += nombreDebiteur;
        sumNombresCrediteurs += nombreCrediteur;
        interetsDebiteurs += rowDebInt;
        interetsCrediteurs += rowCredInt;

        const isFirstSeg = segIdx === 0;
        rows.push({
          rowKey: isFirstSeg ? r.rowKey : `${r.rowKey}-m-${seg.yearMonth}`,
          isOpening: isFirstSeg ? r.isOpening : false,
          isMonthSplit: !isFirstSeg,
          opId: isFirstSeg ? r.opId : null,
          opDate: isFirstSeg ? r.opDate : '—',
          valueDate: seg.startFR,
          endDate: seg.endFR,
          label: isFirstSeg ? r.label : `Changement de mois (${formatMonthLongFR(seg.yearMonth)})`,
          type: r.type,
          amount: isFirstSeg ? r.amount : 0,
          signedBalance: r.signedBalance,
          days: seg.days,
          appliedRate,
          nombreCrediteur,
          nombreDebiteur,
          rowInterest,
        });
      });
    } else {
      // Ligne unique (mode fixe ou intervalle contenu dans un seul mois)
      const valDt = parseDateFR(r.valueDate);
      const ym =
        segs[0]?.yearMonth ??
        (valDt ? `${valDt.getFullYear()}-${String(valDt.getMonth() + 1).padStart(2, '0')}` : '');
      const appliedRate =
        r.signedBalance < 0
          ? getDebitRateForMonth(client, ym)
          : r.signedBalance > 0
          ? creditRate
          : 0;
      const nombreDebiteur = (debitBal * totalRowDays) / 100;
      const nombreCrediteur = (creditBal * totalRowDays) / 100;
      const rowDebInt = (nombreDebiteur * appliedRate) / 360;
      const rowCredInt = (nombreCrediteur * creditRate) / 360;
      const rowInterest = r.signedBalance < 0 ? -rowDebInt : rowCredInt;

      totalDays += totalRowDays;
      sumNombresDebiteurs += nombreDebiteur;
      sumNombresCrediteurs += nombreCrediteur;
      interetsDebiteurs += rowDebInt;
      interetsCrediteurs += rowCredInt;

      rows.push({
        rowKey: r.rowKey,
        isOpening: r.isOpening,
        isMonthSplit: false,
        opId: r.opId,
        opDate: r.opDate,
        valueDate: r.valueDate,
        endDate: nextDate,
        label: r.label,
        type: r.type,
        amount: r.amount,
        signedBalance: r.signedBalance,
        days: totalRowDays,
        appliedRate,
        nombreCrediteur,
        nombreDebiteur,
        rowInterest,
      });
    }
  }

  const soldeBrut = rawRows.length > 0 ? rawRows[rawRows.length - 1].signedBalance : signedInitial;

  const monthlyPFDs: MonthlyPFD[] = Array.from(monthlyOverdraftMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([yearMonth, maxDebit]) => ({
      yearMonth,
      label: formatMonthFR(yearMonth),
      maxDebit,
      cpfd: maxDebit * (cpfdRate / 100),
    }));

  const cpfdBase = monthlyPFDs.reduce((acc, m) => acc + m.maxDebit, 0);
  const cpfdAmount = cpfdBase * (cpfdRate / 100);
  const commissionMouvement = totalDebitMovements * (movRate / 100);
  const commissionsHT = cpfdAmount + commissionMouvement;
  const tvaAmount = commissionMouvement * (TVA_RATE / 100);
  const totalAgiosTTC = interetsDebiteurs + commissionsHT + tvaAmount;
  const coutReelDecouvert =
    sumNombresDebiteurs > 0 ? (totalAgiosTTC * 365) / sumNombresDebiteurs : 0;
  const soldeNetFinal = soldeBrut + interetsCrediteurs - totalAgiosTTC;

  return {
    valid: true,
    endDate,
    rows,
    totalDays,
    totalDebitMovements,
    soldeBrut,
    sumNombresCrediteurs,
    sumNombresDebiteurs,
    interetsCrediteurs,
    interetsDebiteurs,
    monthlyPFDs,
    cpfdBase,
    cpfdAmount,
    commissionMouvement,
    commissionsHT,
    tvaAmount,
    totalAgiosTTC,
    coutReelDecouvert,
    soldeNetFinal,
  };
}

export function loadStoredClients(): ClientAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c) => ({
      ...c,
      debitRateMode: c.debitRateMode === 'variable' ? 'variable' : 'fixed',
      tmmMargin: toNumber(c.tmmMargin),
      monthlyTmm: c.monthlyTmm && typeof c.monthlyTmm === 'object' ? c.monthlyTmm : {},
      endDateMode: c.endDateMode === 'fixed' ? 'fixed' : 'today',
      customEndDate: c.customEndDate ? String(c.customEndDate) : null,
    })) as ClientAccount[];
  } catch {
    return [];
  }
}

export function saveStoredClients(clients: ClientAccount[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clients));
  } catch {
    // Ignore quota errors
  }
}

export function exportStatementCSV(client: ClientAccount, st: AccountStatement): void {
  const sep = ';';
  const f = (n: number, dec = 3) => toNumber(n).toFixed(dec).replace('.', ',');
  const lines: string[] = [
    `COMPTE COURANT — ${client.name}`,
    `Période${sep}Du ${client.initialDate} au ${st.endDate}`,
    '',
    [
      "Date d'op.",
      'Date de valeur',
      'Libellé',
      'Nature',
      'Montant (DT)',
      'Solde cumulé (DT)',
      'Jours (n)',
      'Taux (%)',
      'N. Créd.',
      'N. Déb.',
      'Intérêt (DT)',
    ].join(sep),
  ];

  for (const r of st.rows) {
    lines.push(
      [
        r.opDate,
        r.valueDate,
        `"${r.label.replace(/"/g, '""')}"`,
        r.isMonthSplit ? '' : r.type === 'credit' ? 'Crédit' : 'Débit',
        r.isMonthSplit ? '' : f(r.amount),
        `${r.signedBalance < 0 ? '-' : ''}${f(Math.abs(r.signedBalance))}`,
        String(r.days),
        f(r.appliedRate, 2),
        r.nombreCrediteur > 0 ? f(r.nombreCrediteur, 2) : '',
        r.nombreDebiteur > 0 ? f(r.nombreDebiteur, 2) : '',
        f(r.rowInterest),
      ].join(sep)
    );
  }

  lines.push('');
  lines.push(`Intérêts Créditeurs${sep}${f(st.interetsCrediteurs)}`);
  lines.push(`Intérêts Débiteurs${sep}${f(st.interetsDebiteurs)}`);
  lines.push(`CPFD (Σ PFD mens. = ${f(st.cpfdBase)} DT)${sep}${f(st.cpfdAmount)}`);
  lines.push(`Commission de mouvement${sep}${f(st.commissionMouvement)}`);
  lines.push(`TVA (18% sur comm. mvt)${sep}${f(st.tvaAmount)}`);
  lines.push(`Total Agios TTC${sep}${f(st.totalAgiosTTC)}`);
  lines.push(`Coût réel du découvert (%, base 365 j)${sep}${f(st.coutReelDecouvert, 3)}%`);
  lines.push(`Solde Net Final${sep}${f(st.soldeNetFinal)}`);

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `compte-courant-${st.endDate.replace(/\//g, '-')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
