import { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Landmark,
  UserPlus,
  Trash2,
  User,
  Plus,
  Lock,
  Unlock,
  CheckCircle2,
  SlidersHorizontal,
  Download,
  Printer,
  Calendar,
  Menu,
  X,
  LogOut,
  Cloud,
  CloudOff,
  Loader2,
  Users,
  RefreshCw,
  Eye,
  ArrowLeft,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import {
  computeAccountStatement,
  computeValueDateFR,
  exportStatementCSV,
  formatDT,
  formatDateFR,
  formatNum,
  formatPct,
  getTodayFR,
  listMonthsBetweenFR,
  maskDateFR,
  parseDateFR,
  toNumber,
  type ClientAccount,
  type DebitRateMode,
  type Direction,
  type EndDateMode,
  type Operation,
} from './financeEngine';
import { supabase } from './lib/supabase';
import AuthScreen from './components/AuthScreen';

type SyncStatus = 'idle' | 'loading' | 'saving' | 'synced' | 'error';

const ADMIN_EMAIL = 'jihedbelghali@gmail.com';

interface RegisteredUserRow {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
}

function formatDateTimeFR(iso: string | null): string {
  if (!iso) return 'Jamais';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function normalizeClients(raw: unknown): ClientAccount[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) => {
    const item = (c && typeof c === 'object' ? c : {}) as Partial<ClientAccount>;
    return {
      ...item,
      id: String(item.id || `cli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
      name: String(item.name || 'Client'),
      initialAmount: Math.max(0, toNumber(item.initialAmount)),
      initialType: item.initialType === 'debit' ? 'debit' : 'credit',
      initialDate: String(item.initialDate || getTodayFR()),
      bankDays: Math.max(0, Math.round(toNumber(item.bankDays ?? 1))),
      debitRateMode: item.debitRateMode === 'variable' ? 'variable' : 'fixed',
      debitRate: Math.max(0, toNumber(item.debitRate)),
      tmmMargin: Math.max(0, toNumber(item.tmmMargin)),
      monthlyTmm:
        item.monthlyTmm && typeof item.monthlyTmm === 'object' ? item.monthlyTmm : {},
      creditRate: Math.max(0, toNumber(item.creditRate)),
      cpfdRate: Math.max(0, toNumber(item.cpfdRate)),
      movementCommissionRate: Math.max(0, toNumber(item.movementCommissionRate)),
      endDateMode: item.endDateMode === 'fixed' ? 'fixed' : 'today',
      customEndDate: item.customEndDate ? String(item.customEndDate) : null,
      isClosed: Boolean(item.isClosed),
      closeDate: item.closeDate ? String(item.closeDate) : null,
      operations: Array.isArray(item.operations) ? item.operations : [],
    };
  });
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#0d1f3c] focus:ring-2 focus:ring-[#0d1f3c]/15 focus:outline-none';

interface ClientModalForm {
  name: string;
  initialAmount: string;
  initialType: Direction;
  initialDate: string;
  bankDays: string;
  endDateMode: EndDateMode;
  customEndDate: string;
  debitRateMode: DebitRateMode;
  debitRate: string;
  tmmMargin: string;
  monthlyTmm: Record<string, string>;
  creditRate: string;
  cpfdRate: string;
  movementCommissionRate: string;
}

const DEFAULT_MODAL_FORM: ClientModalForm = {
  name: '',
  initialAmount: '',
  initialType: 'credit',
  initialDate: '',
  bankDays: '1',
  endDateMode: 'today',
  customEndDate: '',
  debitRateMode: 'fixed',
  debitRate: '11,5',
  tmmMargin: '4',
  monthlyTmm: {},
  creditRate: '0',
  cpfdRate: '0,05',
  movementCommissionRate: '0,025',
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');

  const [clients, setClients] = useState<ClientAccount[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Refs pour éviter d'écraser le cloud avant le chargement initial
  const loadedUserIdRef = useRef<string | null>(null);
  const skipNextSaveRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  // Mode consultation / impersonation admin (lecture seule, sans sauvegarde cloud)
  const [impersonatedUser, setImpersonatedUser] = useState<RegisteredUserRow | null>(null);
  const [impersonatingLoadingId, setImpersonatingLoadingId] = useState<string | null>(null);
  const adminOwnClientsRef = useRef<ClientAccount[] | null>(null);
  const adminOwnActiveIdRef = useRef<string>('');

  // Authentification Supabase (session non persistée : connexion requise à chaque ouverture/rechargement)
  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Chargement du workspace utilisateur depuis public.user_workspaces
  const userId = session?.user?.id ?? null;

  useEffect(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (!userId) {
      loadedUserIdRef.current = null;
      skipNextSaveRef.current = true;
      setClients([]);
      setActiveId('');
      setSyncStatus('idle');
      return;
    }

    if (loadedUserIdRef.current === userId) return;

    let cancelled = false;
    setSyncStatus('loading');

    (async () => {
      const { data, error } = await supabase
        .from('user_workspaces')
        .select('data')
        .eq('user_id', userId)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        console.error('Erreur chargement workspace Supabase:', error);
        setSyncStatus('error');
        loadedUserIdRef.current = userId;
        return;
      }

      if (data && data.data && typeof data.data === 'object') {
        const loaded = normalizeClients((data.data as { clients?: unknown }).clients);
        skipNextSaveRef.current = true;
        loadedUserIdRef.current = userId;
        setClients(loaded);
        setActiveId(loaded[0]?.id ?? '');
        setSyncStatus('synced');
      } else {
        // Nouvel utilisateur : initialiser sa ligne dans user_workspaces
        skipNextSaveRef.current = true;
        loadedUserIdRef.current = userId;
        setClients([]);
        setActiveId('');
        const { error: initErr } = await supabase.from('user_workspaces').upsert(
          {
            user_id: userId,
            data: { clients: [] },
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );
        setSyncStatus(initErr ? 'error' : 'synced');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Sauvegarde automatique avec debounce (500ms) dans public.user_workspaces
  // Strictement désactivée tant que le mode impersonation admin est actif
  useEffect(() => {
    if (impersonatedUser) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      return;
    }
    if (!userId || loadedUserIdRef.current !== userId) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    setSyncStatus('saving');
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = window.setTimeout(async () => {
      const { error } = await supabase.from('user_workspaces').upsert(
        {
          user_id: userId,
          data: { clients },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (error) {
        console.error('Erreur sauvegarde workspace Supabase:', error);
        setSyncStatus('error');
      } else {
        setSyncStatus('synced');
      }
    }, 500);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [clients, userId, impersonatedUser]);

  const handleSignOut = async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setAdminModalOpen(false);
    setAdminUsers([]);
    setAdminError('');
    setAdminSelectedUser(null);
    setAdminWorkspaceClients([]);
    setAdminWorkspaceUpdatedAt(null);
    setAdminWorkspaceError('');
    setImpersonatedUser(null);
    setImpersonatingLoadingId(null);
    adminOwnClientsRef.current = null;
    adminOwnActiveIdRef.current = '';
    await supabase.auth.signOut();
    setSession(null);
  };

  // Administration (strictement réservée à ADMIN_EMAIL)
  const isAdmin = session?.user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminUsers, setAdminUsers] = useState<RegisteredUserRow[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminSelectedUser, setAdminSelectedUser] = useState<RegisteredUserRow | null>(null);
  const [adminWorkspaceClients, setAdminWorkspaceClients] = useState<ClientAccount[]>([]);
  const [adminWorkspaceUpdatedAt, setAdminWorkspaceUpdatedAt] = useState<string | null>(null);
  const [adminWorkspaceLoading, setAdminWorkspaceLoading] = useState(false);
  const [adminWorkspaceError, setAdminWorkspaceError] = useState('');

  const fetchRegisteredUsers = async () => {
    if (!isAdmin) return;
    setAdminLoading(true);
    setAdminError('');
    const { data, error } = await supabase.rpc('get_registered_users');
    if (error) {
      setAdminError(error.message || 'Impossible de charger la liste des comptes.');
      setAdminUsers([]);
    } else {
      setAdminUsers(Array.isArray(data) ? (data as RegisteredUserRow[]) : []);
    }
    setAdminLoading(false);
  };

  const fetchUserWorkspaceAdmin = async (userRow: RegisteredUserRow) => {
    if (!isAdmin) return;
    setAdminSelectedUser(userRow);
    setAdminWorkspaceLoading(true);
    setAdminWorkspaceError('');
    setAdminWorkspaceClients([]);
    setAdminWorkspaceUpdatedAt(null);

    const { data, error } = await supabase.rpc('get_user_workspace_admin', {
      target_user_id: userRow.id,
    });

    if (error) {
      setAdminWorkspaceError(
        error.message || "Impossible de charger l'espace de travail de cet utilisateur."
      );
    } else {
      const rows = Array.isArray(data)
        ? (data as { data?: { clients?: unknown } | null; updated_at?: string | null }[])
        : [];
      const first = rows[0];
      if (first && first.data && typeof first.data === 'object') {
        setAdminWorkspaceClients(normalizeClients(first.data.clients));
        setAdminWorkspaceUpdatedAt(first.updated_at ?? null);
      } else {
        setAdminWorkspaceClients([]);
        setAdminWorkspaceUpdatedAt(null);
      }
    }
    setAdminWorkspaceLoading(false);
  };

  const exitImpersonation = () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const restored = [...(adminOwnClientsRef.current ?? [])];
    const restoredActive = adminOwnActiveIdRef.current || restored[0]?.id || '';
    skipNextSaveRef.current = true;
    setImpersonatedUser(null);
    setClients(restored);
    setActiveId(restoredActive);
    setOpDate('');
    setOpLabel('');
    setOpAmount('');
    setOpError('');
    adminOwnClientsRef.current = null;
    adminOwnActiveIdRef.current = '';
    setSyncStatus('synced');
  };

  const openImpersonatedInterface = async (userRow: RegisteredUserRow) => {
    if (!isAdmin) return;
    if (userRow.id === session?.user?.id) {
      if (impersonatedUser) exitImpersonation();
      closeAdminModal();
      return;
    }

    setImpersonatingLoadingId(userRow.id);
    setAdminError('');

    // Sauvegarder en mémoire l'état de l'admin avant d'entrer en mode consultation
    if (!impersonatedUser) {
      if (saveTimerRef.current !== null && userId) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        await supabase.from('user_workspaces').upsert(
          {
            user_id: userId,
            data: { clients },
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );
      }
      adminOwnClientsRef.current = clients;
      adminOwnActiveIdRef.current = activeId;
    }

    const { data, error } = await supabase.rpc('get_user_workspace_admin', {
      target_user_id: userRow.id,
    });

    setImpersonatingLoadingId(null);

    if (error) {
      setAdminError(
        error.message || "Impossible d'ouvrir l'interface de cet utilisateur."
      );
      return;
    }

    const rows = Array.isArray(data)
      ? (data as { data?: { clients?: unknown } | null; updated_at?: string | null }[])
      : [];
    const first = rows[0];
    const loadedClients =
      first && first.data && typeof first.data === 'object'
        ? normalizeClients(first.data.clients)
        : [];

    skipNextSaveRef.current = true;
    setImpersonatedUser(userRow);
    setClients(loadedClients);
    setActiveId(loadedClients[0]?.id ?? '');
    setOpDate('');
    setOpLabel('');
    setOpAmount('');
    setOpError('');
    closeAdminModal();
  };

  const closeAdminModal = () => {
    setAdminModalOpen(false);
    setAdminSelectedUser(null);
    setAdminWorkspaceClients([]);
    setAdminWorkspaceUpdatedAt(null);
    setAdminWorkspaceError('');
  };

  const openAdminModal = () => {
    if (!isAdmin) return;
    setAdminSelectedUser(null);
    setAdminWorkspaceClients([]);
    setAdminWorkspaceUpdatedAt(null);
    setAdminWorkspaceError('');
    setAdminModalOpen(true);
    void fetchRegisteredUsers();
  };

  // Modal Nouveau / Modifier Client
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [clientForm, setClientForm] = useState<ClientModalForm>(DEFAULT_MODAL_FORM);
  const [clientFormError, setClientFormError] = useState('');

  // Formulaire d'ajout d'opération (sur la fiche client)
  const [opDate, setOpDate] = useState('');
  const [opLabel, setOpLabel] = useState('');
  const [opType, setOpType] = useState<Direction>('debit');
  const [opAmount, setOpAmount] = useState('');
  const [opError, setOpError] = useState('');

  // Modal Clôture / Arrêté
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closeDateInput, setCloseDateInput] = useState('');
  const [closeError, setCloseError] = useState('');

  const activeClient = useMemo(
    () => clients.find((c) => c.id === activeId) ?? clients[0] ?? null,
    [clients, activeId]
  );

  const statement = useMemo(
    () => (activeClient ? computeAccountStatement(activeClient) : null),
    [activeClient]
  );

  const previewValDate = useMemo(() => {
    if (!activeClient || !parseDateFR(opDate)) return '';
    return computeValueDateFR(opDate, opType, activeClient.bankDays);
  }, [activeClient, opDate, opType]);

  const modalMonths = useMemo(() => {
    if (!parseDateFR(clientForm.initialDate)) return [];
    const editingClient = editingClientId
      ? clients.find((c) => c.id === editingClientId) ?? null
      : null;
    let endRef =
      clientForm.endDateMode === 'fixed' && parseDateFR(clientForm.customEndDate)
        ? formatDateFR(clientForm.customEndDate)
        : editingClient?.closeDate || getTodayFR();
    if (
      clientForm.endDateMode !== 'fixed' &&
      editingClient &&
      editingClient.operations.length > 0
    ) {
      const endRefDt = parseDateFR(endRef);
      let maxMs = endRefDt ? endRefDt.getTime() : 0;
      for (const op of editingClient.operations) {
        const dt = parseDateFR(op.valueDate);
        if (dt && dt.getTime() > maxMs) {
          maxMs = dt.getTime();
          endRef = formatDateFR(dt);
        }
      }
    }
    return listMonthsBetweenFR(clientForm.initialDate, endRef);
  }, [
    clientForm.initialDate,
    clientForm.endDateMode,
    clientForm.customEndDate,
    editingClientId,
    clients,
  ]);

  // Mise à jour centralisée (la sauvegarde cloud debouncée se déclenche automatiquement)
  const updateClients = (updater: (prev: ClientAccount[]) => ClientAccount[]) => {
    setClients((prev) => updater(prev));
  };

  // --- Gestion Clients ---
  const openNewClientModal = () => {
    setEditingClientId(null);
    setClientForm(DEFAULT_MODAL_FORM);
    setClientFormError('');
    setClientModalOpen(true);
  };

  const openEditClientModal = (c: ClientAccount) => {
    setEditingClientId(c.id);
    const tmmStrings: Record<string, string> = {};
    if (c.monthlyTmm) {
      for (const [k, v] of Object.entries(c.monthlyTmm)) {
        tmmStrings[k] = String(v);
      }
    }
    setClientForm({
      name: c.name,
      initialAmount: String(c.initialAmount),
      initialType: c.initialType,
      initialDate: c.initialDate,
      bankDays: String(c.bankDays),
      endDateMode: c.endDateMode === 'fixed' ? 'fixed' : 'today',
      customEndDate: c.customEndDate ?? '',
      debitRateMode: c.debitRateMode === 'variable' ? 'variable' : 'fixed',
      debitRate: String(c.debitRate),
      tmmMargin: String(c.tmmMargin ?? 4),
      monthlyTmm: tmmStrings,
      creditRate: String(c.creditRate),
      cpfdRate: String(c.cpfdRate),
      movementCommissionRate: String(c.movementCommissionRate),
    });
    setClientFormError('');
    setClientModalOpen(true);
  };

  const handleSaveClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientForm.name.trim()) {
      setClientFormError('Veuillez saisir le nom du client.');
      return;
    }
    const parsedInitDate = parseDateFR(clientForm.initialDate);
    if (!parsedInitDate) {
      setClientFormError('Date du solde initial invalide (format requis : jj/mm/aaaa).');
      return;
    }
    const normInitDate = formatDateFR(parsedInitDate);

    let normCustomEndDate: string | null = null;
    if (clientForm.endDateMode === 'fixed') {
      const parsedEndDate = parseDateFR(clientForm.customEndDate);
      if (!parsedEndDate) {
        setClientFormError("Date d'arrêté fixe invalide (format requis : jj/mm/aaaa).");
        return;
      }
      if (parsedEndDate.getTime() < parsedInitDate.getTime()) {
        setClientFormError(
          `La date d'arrêté fixe doit être postérieure ou égale au ${normInitDate}.`
        );
        return;
      }
      normCustomEndDate = formatDateFR(parsedEndDate);
    }

    const parsedMonthlyTmm: Record<string, number> = {};
    for (const [ym, valStr] of Object.entries(clientForm.monthlyTmm)) {
      if (valStr.trim() !== '') {
        parsedMonthlyTmm[ym] = Math.max(0, toNumber(valStr));
      }
    }

    if (editingClientId) {
      updateClients((prev) =>
        prev.map((c) =>
          c.id === editingClientId
            ? {
                ...c,
                name: clientForm.name.trim(),
                initialAmount: Math.max(0, toNumber(clientForm.initialAmount)),
                initialType: clientForm.initialType,
                initialDate: normInitDate,
                bankDays: Math.max(0, Math.round(toNumber(clientForm.bankDays))),
                endDateMode: clientForm.endDateMode,
                customEndDate: normCustomEndDate,
                debitRateMode: clientForm.debitRateMode,
                debitRate: Math.max(0, toNumber(clientForm.debitRate)),
                tmmMargin: Math.max(0, toNumber(clientForm.tmmMargin)),
                monthlyTmm: parsedMonthlyTmm,
                creditRate: Math.max(0, toNumber(clientForm.creditRate)),
                cpfdRate: Math.max(0, toNumber(clientForm.cpfdRate)),
                movementCommissionRate: Math.max(0, toNumber(clientForm.movementCommissionRate)),
              }
            : c
        )
      );
    } else {
      const newClient: ClientAccount = {
        id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: clientForm.name.trim(),
        initialAmount: Math.max(0, toNumber(clientForm.initialAmount)),
        initialType: clientForm.initialType,
        initialDate: normInitDate,
        bankDays: Math.max(0, Math.round(toNumber(clientForm.bankDays))),
        endDateMode: clientForm.endDateMode,
        customEndDate: normCustomEndDate,
        debitRateMode: clientForm.debitRateMode,
        debitRate: Math.max(0, toNumber(clientForm.debitRate)),
        tmmMargin: Math.max(0, toNumber(clientForm.tmmMargin)),
        monthlyTmm: parsedMonthlyTmm,
        creditRate: Math.max(0, toNumber(clientForm.creditRate)),
        cpfdRate: Math.max(0, toNumber(clientForm.cpfdRate)),
        movementCommissionRate: Math.max(0, toNumber(clientForm.movementCommissionRate)),
        isClosed: false,
        closeDate: null,
        operations: [],
      };
      updateClients((prev) => [newClient, ...prev]);
      setActiveId(newClient.id);
    }

    setClientModalOpen(false);
    setMobileMenuOpen(false);
  };

  const handleDeleteClient = (id: string) => {
    updateClients((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeId === id) setActiveId(next[0]?.id ?? '');
      return next;
    });
  };

  const handleResetAll = () => {
    setClients([]);
    setActiveId('');
    setOpDate('');
    setOpLabel('');
    setOpAmount('');
    setOpError('');
  };

  // --- Gestion Opérations ---
  const handleAddOperation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) {
      setOpError('Aucun client sélectionné.');
      return;
    }
    if (activeClient.isClosed) {
      setOpError('Ce compte est clôturé. Cliquez sur « Rouvrir » pour ajouter une opération.');
      return;
    }
    const parsedOpDt = parseDateFR(opDate);
    if (!parsedOpDt) {
      setOpError("Veuillez saisir une date d'opération valide au format jj/mm/aaaa (ex: 09/04/2026).");
      return;
    }
    const parsedAmt = toNumber(opAmount);
    if (parsedAmt <= 0) {
      setOpError('Veuillez saisir un montant strictement positif (en DT).');
      return;
    }

    const normOpDate = formatDateFR(parsedOpDt);
    const valueDate = computeValueDateFR(normOpDate, opType, activeClient.bankDays);

    const newOp: Operation = {
      id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      opDate: normOpDate,
      valueDate,
      label: opLabel.trim() || (opType === 'credit' ? 'Crédit' : 'Débit'),
      type: opType,
      amount: parsedAmt,
    };

    const targetId = activeClient.id;
    updateClients((prev) =>
      prev.map((c) =>
        c.id === targetId ? { ...c, operations: [...(c.operations || []), newOp] } : c
      )
    );

    setOpDate('');
    setOpLabel('');
    setOpAmount('');
    setOpError('');
  };

  const handleDeleteOperation = (opId: string) => {
    if (!activeClient || activeClient.isClosed) return;
    const targetId = activeClient.id;
    updateClients((prev) =>
      prev.map((c) =>
        c.id === targetId
          ? { ...c, operations: (c.operations || []).filter((o) => o.id !== opId) }
          : c
      )
    );
  };

  // --- Clôture / Réouverture ---
  const openCloseModal = () => {
    if (!activeClient || !statement) return;
    setCloseDateInput(activeClient.closeDate || statement.endDate);
    setCloseError('');
    setCloseModalOpen(true);
  };

  const handleConfirmClose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) return;
    const parsedClose = parseDateFR(closeDateInput);
    if (!parsedClose) {
      setCloseError('Veuillez saisir une date de clôture valide au format jj/mm/aaaa.');
      return;
    }
    const parsedInit = parseDateFR(activeClient.initialDate);
    if (parsedInit && parsedClose.getTime() < parsedInit.getTime()) {
      setCloseError(
        `La date de clôture doit être postérieure ou égale au ${activeClient.initialDate}.`
      );
      return;
    }
    const targetId = activeClient.id;
    const normClose = formatDateFR(parsedClose);
    updateClients((prev) =>
      prev.map((c) => (c.id === targetId ? { ...c, isClosed: true, closeDate: normClose } : c))
    );
    setCloseModalOpen(false);
  };

  const handleReopen = () => {
    if (!activeClient) return;
    const targetId = activeClient.id;
    updateClients((prev) =>
      prev.map((c) => (c.id === targetId ? { ...c, isClosed: false, closeDate: null } : c))
    );
  };

  // --- Sidebar ---
  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0d1f3c] text-slate-100">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
            <Landmark className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">COMPTE COURANT</div>
            <div className="text-[10px] font-medium tracking-wider text-sky-300/90 uppercase">
              Gestion Clients • DT
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="border-b border-white/10 p-3">
        <button
          type="button"
          onClick={openNewClientModal}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
        >
          <UserPlus className="h-3.5 w-3.5" />+ Nouveau Client
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3">
        <div className="mb-1.5 flex items-center justify-between px-2 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
          <span>Clients</span>
          <span className="font-mono">{clients.length}</span>
        </div>

        {clients.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-400">
            Aucun client enregistré.
          </div>
        ) : (
          <div className="space-y-1">
            {clients.map((c) => {
              const isSelected = c.id === activeClient?.id;
              return (
                <div
                  key={c.id}
                  onClick={() => {
                    setActiveId(c.id);
                    setOpError('');
                    setMobileMenuOpen(false);
                  }}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 transition ${
                    isSelected ? 'bg-sky-500/20 ring-1 ring-sky-400/50' : 'hover:bg-white/5'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                      <span
                        className={`truncate text-xs font-semibold ${
                          isSelected ? 'text-white' : 'text-slate-200'
                        }`}
                      >
                        {c.name}
                      </span>
                      {c.isClosed && <Lock className="h-3 w-3 shrink-0 text-emerald-400" />}
                    </div>
                    <div className="mt-0.5 pl-5 font-mono text-[10px] text-slate-400">
                      {formatDT(c.initialAmount)} ({c.initialType === 'credit' ? 'Créd.' : 'Déb.'})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteClient(c.id);
                    }}
                    className="cursor-pointer rounded p-1 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                    title="Supprimer le client"
                    aria-label={`Supprimer ${c.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-white/10 px-4 py-3 text-[10px] text-slate-400">
        <div className="flex items-center justify-between">
          <span>Devise</span>
          <span className="font-mono font-semibold text-slate-200">DT (3 décimales)</span>
        </div>
        <button
          type="button"
          onClick={handleResetAll}
          className="w-full cursor-pointer rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] font-medium text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/20 hover:text-rose-200"
        >
          Réinitialiser toutes les données
        </button>
      </div>
    </div>
  );

  if (!session) {
    return <AuthScreen />;
  }

  const syncBadge = impersonatedUser ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-300">
      <Eye className="h-3 w-3" />
      Consultation (non enregistré)
    </span>
  ) : (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        syncStatus === 'saving' || syncStatus === 'loading'
          ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
          : syncStatus === 'error'
          ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
          : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
      }`}
    >
      {syncStatus === 'saving' || syncStatus === 'loading' ? (
        <>
          <Loader2 className="h-3 w-3 animate-spin" />
          Enregistrement...
        </>
      ) : syncStatus === 'error' ? (
        <>
          <CloudOff className="h-3 w-3" />
          Erreur synchro
        </>
      ) : (
        <>
          <Cloud className="h-3 w-3" />
          Synchronisé
        </>
      )}
    </span>
  );

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      {/* Sidebar Desktop */}
      <aside className="hidden w-72 shrink-0 lg:block no-print">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Sidebar Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] shadow-2xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header Mobile */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 bg-[#0d1f3c] px-4 py-3 text-white lg:hidden no-print">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-xs font-bold">
              {activeClient ? activeClient.name : 'COMPTE COURANT'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-semibold text-slate-100 hover:bg-white/20"
            title="Déconnexion"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Quitter</span>
          </button>
        </header>

        {/* Barre supérieure utilisateur + synchronisation */}
        <div className="border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur-xs sm:px-6 lg:px-8 no-print">
          <div className="mx-auto flex w-full max-w-[1380px] flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="truncate font-medium text-slate-600">
                {session.user.email}
              </span>
              {syncBadge}
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={openAdminModal}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-[#0d1f3c]/30 hover:bg-slate-100 hover:text-[#0d1f3c]"
                >
                  <Users className="h-3.5 w-3.5 text-[#0d1f3c]" />
                  Comptes inscrits
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="hidden cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 lg:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" />
                Déconnexion
              </button>
            </div>
          </div>
        </div>

        {/* Bandeau Mode Admin (impersonation lecture seule) */}
        {isAdmin && impersonatedUser && (
          <div className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 sm:px-6 lg:px-8 no-print">
            <div className="mx-auto flex w-full max-w-[1380px] flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 text-amber-950">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                <span className="truncate">
                  <strong>Mode Admin :</strong> vous visualisez l’interface de{' '}
                  <strong className="font-mono">{impersonatedUser.email || 'cet utilisateur'}</strong>
                </span>
                <span className="hidden text-[11px] text-amber-700 sm:inline">
                  (sauvegarde cloud désactivée)
                </span>
              </div>
              <button
                type="button"
                onClick={exitImpersonation}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0d1f3c] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#16305a]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Revenir à mon compte
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-5 sm:px-6 lg:px-8 print-full">
          {!activeClient || !statement ? (
            <div className="flex min-h-[65vh] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <UserPlus className="mb-3 h-10 w-10 text-slate-400" />
              <h2 className="text-base font-bold text-slate-800">Aucun client enregistré</h2>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Cliquez sur « + Nouveau Client » pour créer un compte courant et saisir vos
                opérations.
              </p>
              <button
                type="button"
                onClick={openNewClientModal}
                className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0d1f3c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16305a]"
              >
                <UserPlus className="h-4 w-4" />+ Nouveau Client
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* 1. EN-TÊTE — SOLDE ARRÊTÉ AU JJ/MM/AAAA + SOLDE BRUT EN PETIT */}
              <section className="rounded-xl border border-slate-200 bg-white px-6 py-5 shadow-xs print-card">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-sm font-bold tracking-wide text-slate-600 uppercase">
                        {activeClient.name}
                      </h1>
                      {activeClient.isClosed && activeClient.closeDate ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          <Lock className="h-3 w-3" />
                          Clôturé le {activeClient.closeDate}
                        </span>
                      ) : activeClient.endDateMode === 'fixed' && activeClient.customEndDate ? (
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                          Arrêté fixe
                        </span>
                      ) : (
                        <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
                          En cours
                        </span>
                      )}
                    </div>

                    {/* Titre clair : Solde arrêté au jj/mm/aaaa */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-base font-bold text-[#0d1f3c] sm:text-lg">
                      <Calendar className="h-4 w-4 shrink-0 text-sky-600" />
                      <span>
                        Solde arrêté au{' '}
                        <span className="font-mono font-extrabold tracking-tight text-[#0d1f3c] tabular-nums">
                          {statement.endDate}
                        </span>
                      </span>
                    </div>

                    {/* Solde Net Final en très grand */}
                    <div className="mt-1 flex flex-wrap items-baseline gap-3">
                      <div
                        className={`font-mono text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl ${
                          statement.soldeNetFinal < 0 ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {statement.soldeNetFinal < 0 ? '−' : '+'}
                        {formatDT(Math.abs(statement.soldeNetFinal))}
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-bold uppercase ${
                          statement.soldeNetFinal < 0
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        Solde Net Final ({statement.soldeNetFinal < 0 ? 'Débiteur' : 'Créditeur'})
                      </span>
                    </div>

                    {/* Solde Brut / Instantané en petit juste en dessous */}
                    <div className="mt-1.5 text-xs text-slate-500">
                      Solde Brut / Instantané :{' '}
                      <strong
                        className={`font-mono ${
                          statement.soldeBrut < 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {statement.soldeBrut < 0 ? '−' : '+'}
                        {formatDT(Math.abs(statement.soldeBrut))}
                      </strong>{' '}
                      <span className="ml-2 text-slate-400">
                        • Jours de banque : {activeClient.bankDays} j
                      </span>
                    </div>
                  </div>

                  {/* Actions à droite */}
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    {activeClient.isClosed ? (
                      <button
                        type="button"
                        onClick={handleReopen}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        Rouvrir
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={openCloseModal}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0d1f3c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16305a]"
                      >
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        Clôturer / Arrêter le compte
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditClientModal(activeClient)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Paramètres
                    </button>
                  </div>
                </div>
              </section>

              {/* 2. FORMULAIRE D'AJOUT D'OPÉRATION SUR UNE LIGNE */}
              {activeClient.isClosed ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900 no-print">
                  <span className="flex items-center gap-2 font-medium">
                    <Lock className="h-3.5 w-3.5 text-emerald-700" />
                    Compte clôturé le {activeClient.closeDate}.
                  </span>
                  <button
                    type="button"
                    onClick={handleReopen}
                    className="cursor-pointer font-semibold text-emerald-800 underline"
                  >
                    Rouvrir pour modifier
                  </button>
                </div>
              ) : (
                <section className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs no-print">
                  <form
                    onSubmit={handleAddOperation}
                    noValidate
                    className="grid grid-cols-1 items-center gap-2.5 sm:grid-cols-2 lg:grid-cols-12"
                  >
                    <div className="lg:col-span-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="jj/mm/aaaa"
                        aria-label="Date d'opération"
                        value={opDate}
                        onChange={(e) => {
                          setOpDate(maskDateFR(e.target.value, opDate));
                          setOpError('');
                        }}
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>

                    <div className="lg:col-span-4">
                      <input
                        type="text"
                        placeholder="Libellé (ex: Versement chèque)"
                        aria-label="Libellé"
                        value={opLabel}
                        onChange={(e) => {
                          setOpLabel(e.target.value);
                          setOpError('');
                        }}
                        className={inputCls}
                      />
                    </div>

                    <div className="lg:col-span-2">
                      <select
                        aria-label="Nature"
                        value={opType}
                        onChange={(e) => setOpType(e.target.value as Direction)}
                        className={`${inputCls} font-semibold ${
                          opType === 'credit' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        <option value="debit">Débit</option>
                        <option value="credit">Crédit</option>
                      </select>
                    </div>

                    <div className="lg:col-span-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Montant (DT)"
                        aria-label="Montant (DT)"
                        value={opAmount}
                        onChange={(e) => {
                          setOpAmount(e.target.value);
                          setOpError('');
                        }}
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>

                    <div className="lg:col-span-2">
                      <button
                        type="submit"
                        className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#0d1f3c] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#16305a]"
                      >
                        <Plus className="h-4 w-4" />
                        Ajouter
                      </button>
                    </div>
                  </form>

                  {opError && (
                    <div
                      role="alert"
                      className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                    >
                      {opError}
                    </div>
                  )}

                  {previewValDate && !opError && (
                    <div className="mt-2 flex items-center justify-end text-[11px] text-slate-500">
                      Date de valeur automatique :{' '}
                      <strong className="ml-1 font-mono text-[#0d1f3c]">{previewValDate}</strong>
                    </div>
                  )}
                </section>
              )}

              {/* 3. TABLEAU UNIQUE + DÉCOMPTE FINAL */}
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs print-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[#0d1f3c]" />
                    {activeClient.isClosed && activeClient.closeDate ? (
                      <span className="font-bold text-emerald-800">
                        Arrêté définitif au {activeClient.closeDate}
                      </span>
                    ) : activeClient.endDateMode === 'fixed' && activeClient.customEndDate ? (
                      <span className="font-semibold text-slate-700">
                        Arrêté fixe au{' '}
                        <strong className="font-mono text-[#0d1f3c]">{statement.endDate}</strong>
                      </span>
                    ) : (
                      <span className="font-semibold text-slate-700">
                        Arrêté provisoire au{' '}
                        <strong className="font-mono text-[#0d1f3c]">{statement.endDate}</strong>
                        <span className="ml-1 text-slate-400">(aujourd’hui)</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => exportStatementCSV(activeClient, statement)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Download className="h-3 w-3" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0d1f3c] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#16305a]"
                    >
                      <Printer className="h-3 w-3" />
                      PDF
                    </button>
                  </div>
                </div>

                {!statement.valid ? (
                  <div className="p-5 text-xs text-rose-700">{statement.error}</div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[1080px] border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#0d1f3c] text-[10px] font-semibold tracking-wider text-slate-100 uppercase">
                            <th className="px-2.5 py-3 text-left">Date d’op.</th>
                            <th className="px-2.5 py-3 text-left">Date valeur</th>
                            <th className="px-3 py-3 text-left">Libellé</th>
                            <th className="px-2 py-3 text-center">Nature</th>
                            <th className="px-2.5 py-3 text-right">Montant (DT)</th>
                            <th className="px-2.5 py-3 text-right">Solde cumulé (DT)</th>
                            <th className="px-2 py-3 text-center">Jours (n)</th>
                            <th className="px-2.5 py-3 text-right">Taux (%)</th>
                            <th className="px-2.5 py-3 text-right text-emerald-200">N. Créd.</th>
                            <th className="px-2.5 py-3 text-right text-rose-200">N. Déb.</th>
                            <th className="px-2.5 py-3 text-right">Intérêt (DT)</th>
                            <th className="px-2 py-3 text-center no-print">Action</th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-slate-100">
                          {statement.rows.map((r) => (
                            <tr
                              key={r.rowKey}
                              className={
                                r.isOpening
                                  ? 'bg-slate-50/90 font-medium'
                                  : r.isMonthSplit
                                  ? 'bg-amber-50/35 text-slate-600'
                                  : 'hover:bg-slate-50'
                              }
                            >
                              <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-slate-500">
                                {r.opDate}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2.5 font-mono font-semibold text-slate-900">
                                {r.valueDate}
                              </td>
                              <td className="px-3 py-2.5 font-medium text-slate-800">{r.label}</td>
                              <td className="px-2 py-2.5 text-center">
                                {r.isMonthSplit ? (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                    TMM
                                  </span>
                                ) : (
                                  <span
                                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      r.type === 'credit'
                                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                        : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                    }`}
                                  >
                                    {r.type === 'credit' ? 'Crédit' : 'Débit'}
                                  </span>
                                )}
                              </td>
                              <td
                                className={`whitespace-nowrap px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                  r.isMonthSplit
                                    ? 'text-slate-400'
                                    : r.type === 'credit'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {r.isMonthSplit ? '—' : formatDT(r.amount, false)}
                              </td>
                              <td
                                className={`whitespace-nowrap px-2.5 py-2.5 text-right font-mono font-bold tabular-nums ${
                                  r.signedBalance < 0 ? 'text-rose-700' : 'text-emerald-700'
                                }`}
                              >
                                {r.signedBalance < 0 ? '−' : '+'}
                                {formatDT(Math.abs(r.signedBalance), false)}
                              </td>
                              <td className="px-2 py-2.5 text-center font-mono font-bold text-slate-800 tabular-nums">
                                {r.days}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                                {formatPct(r.appliedRate, 2)}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono text-emerald-700 tabular-nums">
                                {r.nombreCrediteur > 0 ? formatNum(r.nombreCrediteur, 2) : '—'}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono text-rose-700 tabular-nums">
                                {r.nombreDebiteur > 0 ? formatNum(r.nombreDebiteur, 2) : '—'}
                              </td>
                              <td
                                className={`whitespace-nowrap px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                  r.rowInterest < 0
                                    ? 'text-rose-700'
                                    : r.rowInterest > 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-400'
                                }`}
                              >
                                {r.rowInterest > 0 ? '+' : r.rowInterest < 0 ? '−' : ''}
                                {formatDT(Math.abs(r.rowInterest), false)}
                              </td>
                              <td className="px-2 py-2.5 text-center no-print">
                                {!r.isOpening && r.opId && !activeClient.isClosed ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteOperation(r.opId!)}
                                    className="cursor-pointer rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Supprimer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>

                        <tfoot>
                          <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                            <td colSpan={5} className="px-3 py-3 text-[11px] uppercase">
                              TOTAUX AU {statement.endDate}
                            </td>
                            <td
                              className={`whitespace-nowrap px-2.5 py-3 text-right font-mono tabular-nums ${
                                statement.soldeBrut < 0 ? 'text-rose-700' : 'text-emerald-700'
                              }`}
                            >
                              {statement.soldeBrut < 0 ? '−' : '+'}
                              {formatDT(Math.abs(statement.soldeBrut), false)}
                            </td>
                            <td className="px-2 py-3 text-center font-mono tabular-nums">
                              {statement.totalDays}
                            </td>
                            <td className="px-2.5 py-3 text-right text-slate-400">—</td>
                            <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono text-emerald-700 tabular-nums">
                              {formatNum(statement.sumNombresCrediteurs, 2)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono text-rose-700 tabular-nums">
                              {formatNum(statement.sumNombresDebiteurs, 2)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono tabular-nums">
                              {statement.interetsCrediteurs - statement.interetsDebiteurs >= 0 ? (
                                <span className="text-emerald-700">
                                  +
                                  {formatDT(
                                    statement.interetsCrediteurs - statement.interetsDebiteurs,
                                    false
                                  )}
                                </span>
                              ) : (
                                <span className="text-rose-700">
                                  −
                                  {formatDT(
                                    statement.interetsDebiteurs - statement.interetsCrediteurs,
                                    false
                                  )}
                                </span>
                              )}
                            </td>
                            <td className="no-print" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Décompte final en bas du tableau */}
                    <div className="border-t border-slate-200 bg-slate-50/95 px-5 py-4">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
                        <div className="rounded-lg border border-emerald-200/80 bg-white px-3 py-2">
                          <div className="text-[10px] font-semibold text-emerald-700 uppercase">
                            Intérêts Créd. ({formatPct(activeClient.creditRate, 2)})
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                            +{formatDT(statement.interetsCrediteurs)}
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-semibold text-slate-500 uppercase">
                            {activeClient.debitRateMode === 'variable'
                              ? `Intérêts Déb. (TMM + ${formatPct(activeClient.tmmMargin ?? 0, 2)})`
                              : `Intérêts Déb. (${formatPct(activeClient.debitRate, 2)})`}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-rose-700 tabular-nums">
                            {formatDT(statement.interetsDebiteurs)}
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-semibold text-slate-500 uppercase">
                            CPFD ({formatPct(activeClient.cpfdRate, 3)})
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {formatDT(statement.cpfdAmount)}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            Σ PFD : {formatDT(statement.cpfdBase, false)}
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-semibold text-slate-500 uppercase">
                            Comm. Mvt ({formatPct(activeClient.movementCommissionRate, 3)})
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {formatDT(statement.commissionMouvement)}
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-semibold text-slate-500 uppercase">
                            TVA (18 %)
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {formatDT(statement.tvaAmount)}
                          </div>
                          <div className="text-[10px] text-slate-400">Sur comm. mvt</div>
                        </div>

                        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
                          <div className="text-[10px] font-bold text-rose-800 uppercase">
                            Total Agios TTC
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-extrabold text-rose-700 tabular-nums">
                            {formatDT(statement.totalAgiosTTC)}
                          </div>
                        </div>

                        <div className="rounded-lg border border-[#0d1f3c]/25 bg-[#0d1f3c] px-3 py-2 text-white">
                          <div className="text-[10px] font-bold text-sky-200 uppercase">
                            Solde Net Final
                          </div>
                          <div
                            className={`mt-0.5 font-mono text-sm font-extrabold tabular-nums ${
                              statement.soldeNetFinal < 0 ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            {statement.soldeNetFinal < 0 ? '−' : '+'}
                            {formatDT(Math.abs(statement.soldeNetFinal))}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
                        <div className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs">
                          <span className="font-semibold text-amber-900">
                            Coût réel du découvert (%) :
                          </span>
                          <strong className="font-mono text-sm font-extrabold text-amber-800 tabular-nums">
                            {formatPct(statement.coutReelDecouvert, 3)}
                          </strong>
                        </div>

                        {statement.cpfdBase > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {statement.monthlyPFDs.map((m) => (
                              <span
                                key={m.yearMonth}
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-slate-600"
                              >
                                {m.label} :{' '}
                                <strong className="font-mono text-rose-700">
                                  {formatDT(m.maxDebit, false)}
                                </strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Modal Nouveau / Modifier Client */}
      {clientModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between rounded-t-xl bg-[#0d1f3c] px-5 py-3.5 text-white">
              <h3 className="text-sm font-bold">
                {editingClientId ? 'Modifier le client' : 'Nouveau Client — Compte Courant'}
              </h3>
              <button
                type="button"
                onClick={() => setClientModalOpen(false)}
                className="cursor-pointer rounded p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveClient} noValidate className="space-y-4 p-5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Nom du client</label>
                <input
                  type="text"
                  placeholder="Nom ou raison sociale"
                  value={clientForm.name}
                  onChange={(e) => {
                    setClientForm((p) => ({ ...p, name: e.target.value }));
                    setClientFormError('');
                  }}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Solde initial (DT)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0,000"
                    value={clientForm.initialAmount}
                    onChange={(e) => {
                      setClientForm((p) => ({ ...p, initialAmount: e.target.value }));
                      setClientFormError('');
                    }}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Nature</label>
                  <select
                    value={clientForm.initialType}
                    onChange={(e) =>
                      setClientForm((p) => ({ ...p, initialType: e.target.value as Direction }))
                    }
                    className={`${inputCls} font-semibold`}
                  >
                    <option value="credit">Créditeur</option>
                    <option value="debit">Débiteur</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Date du solde initial (jj/mm/aaaa)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="jj/mm/aaaa"
                    value={clientForm.initialDate}
                    onChange={(e) => {
                      setClientForm((p) => ({
                        ...p,
                        initialDate: maskDateFR(e.target.value, p.initialDate),
                      }));
                      setClientFormError('');
                    }}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Jours de banque
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="1"
                    value={clientForm.bankDays}
                    onChange={(e) =>
                      setClientForm((p) => ({ ...p, bankDays: e.target.value }))
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {/* Date d'arrêté du compte : Jusqu'à aujourd'hui ou Date fixe */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Date d’arrêté du compte</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setClientForm((p) => ({ ...p, endDateMode: 'today' }));
                        setClientFormError('');
                      }}
                      className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        clientForm.endDateMode === 'today'
                          ? 'bg-[#0d1f3c] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Jusqu’à aujourd’hui
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setClientForm((p) => ({ ...p, endDateMode: 'fixed' }));
                        setClientFormError('');
                      }}
                      className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        clientForm.endDateMode === 'fixed'
                          ? 'bg-[#0d1f3c] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Date d’arrêté fixe
                    </button>
                  </div>
                </div>

                {clientForm.endDateMode === 'today' ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" />
                    <span>
                      Calculé automatiquement jusqu’au{' '}
                      <strong className="font-mono text-slate-700">{getTodayFR()}</strong>
                    </span>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Date d’arrêté fixe (jj/mm/aaaa)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="ex: 31/03/2026"
                      value={clientForm.customEndDate}
                      onChange={(e) => {
                        setClientForm((p) => ({
                          ...p,
                          customEndDate: maskDateFR(e.target.value, p.customEndDate),
                        }));
                        setClientFormError('');
                      }}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </div>
                )}
              </div>

              {/* Mode de taux débiteur : Fixe ou Variable (TMM mensuel + marge) */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Mode de taux débiteur</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setClientForm((p) => ({ ...p, debitRateMode: 'fixed' }))}
                      className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        clientForm.debitRateMode === 'fixed'
                          ? 'bg-[#0d1f3c] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Taux fixe (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setClientForm((p) => ({ ...p, debitRateMode: 'variable' }))}
                      className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        clientForm.debitRateMode === 'variable'
                          ? 'bg-[#0d1f3c] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Taux variable (TMM + marge)
                    </button>
                  </div>
                </div>

                {clientForm.debitRateMode === 'fixed' ? (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Taux débiteur fixe (%)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={clientForm.debitRate}
                      onChange={(e) =>
                        setClientForm((p) => ({ ...p, debitRate: e.target.value }))
                      }
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">
                        Marge fixe (%)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="4"
                        value={clientForm.tmmMargin}
                        onChange={(e) =>
                          setClientForm((p) => ({ ...p, tmmMargin: e.target.value }))
                        }
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 font-semibold text-slate-700">
                        TMM mensuel (%) par mois couvert
                      </div>
                      {modalMonths.length === 0 ? (
                        <div className="text-[11px] text-slate-500">
                          Saisissez d’abord la date du solde initial (jj/mm/aaaa) pour afficher les
                          mois.
                        </div>
                      ) : (
                        <div className="max-h-36 grid grid-cols-2 gap-2 overflow-y-auto pr-1">
                          {modalMonths.map((m) => {
                            const tmmVal = clientForm.monthlyTmm[m.yearMonth] ?? '';
                            const totalMonthlyRate =
                              toNumber(tmmVal) + toNumber(clientForm.tmmMargin);
                            return (
                              <div
                                key={m.yearMonth}
                                className="rounded-lg border border-slate-200 bg-white p-2"
                              >
                                <div className="mb-1 flex items-center justify-between text-[10px]">
                                  <span className="font-semibold text-slate-700">{m.label}</span>
                                  <span className="font-mono font-bold text-[#0d1f3c]">
                                    = {formatPct(totalMonthlyRate, 2)}
                                  </span>
                                </div>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="TMM %"
                                  value={tmmVal}
                                  onChange={(e) =>
                                    setClientForm((p) => ({
                                      ...p,
                                      monthlyTmm: {
                                        ...p.monthlyTmm,
                                        [m.yearMonth]: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px] tabular-nums focus:border-[#0d1f3c] focus:outline-none"
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Taux créd. (%)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={clientForm.creditRate}
                    onChange={(e) =>
                      setClientForm((p) => ({ ...p, creditRate: e.target.value }))
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">CPFD (%)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={clientForm.cpfdRate}
                    onChange={(e) =>
                      setClientForm((p) => ({ ...p, cpfdRate: e.target.value }))
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Comm. mvt (%)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={clientForm.movementCommissionRate}
                    onChange={(e) =>
                      setClientForm((p) => ({ ...p, movementCommissionRate: e.target.value }))
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {clientFormError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                >
                  {clientFormError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setClientModalOpen(false)}
                  className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-[#0d1f3c] px-4 py-1.5 font-semibold text-white hover:bg-[#16305a]"
                >
                  {editingClientId ? 'Enregistrer' : 'Créer le client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Clôturer / Arrêter */}
      {closeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between rounded-t-xl bg-[#0d1f3c] px-5 py-3.5 text-white">
              <h3 className="text-sm font-bold">Clôturer / Arrêter le compte</h3>
              <button
                type="button"
                onClick={() => setCloseModalOpen(false)}
                className="cursor-pointer rounded p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmClose} noValidate className="space-y-4 p-5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Date de clôture / d’arrêté (jj/mm/aaaa)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="jj/mm/aaaa"
                  value={closeDateInput}
                  onChange={(e) => {
                    setCloseDateInput(maskDateFR(e.target.value, closeDateInput));
                    setCloseError('');
                  }}
                  className={`${inputCls} font-mono tabular-nums`}
                />
                {closeError && (
                  <p className="mt-1.5 font-semibold text-rose-600">{closeError}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setCloseModalOpen(false)}
                  className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500"
                >
                  Confirmer et Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Administration : Comptes inscrits & lecture seule workspace (strictement réservé à ADMIN_EMAIL) */}
      {isAdmin && adminModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 bg-[#0d1f3c] px-5 py-3.5 text-white">
              <div className="flex min-w-0 items-center gap-2">
                {adminSelectedUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAdminSelectedUser(null);
                        setAdminWorkspaceError('');
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-semibold text-slate-100 hover:bg-white/20"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Retour
                    </button>
                    <h3 className="truncate text-sm font-bold">
                      {adminSelectedUser.email || 'Utilisateur'}
                    </h3>
                    <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                      Lecture seule
                    </span>
                  </>
                ) : (
                  <>
                    <Users className="h-4 w-4 text-sky-300" />
                    <h3 className="text-sm font-bold">Comptes inscrits</h3>
                    {!adminLoading && !adminError && (
                      <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-200">
                        {adminUsers.length}
                      </span>
                    )}
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    adminSelectedUser
                      ? void fetchUserWorkspaceAdmin(adminSelectedUser)
                      : void fetchRegisteredUsers()
                  }
                  disabled={adminSelectedUser ? adminWorkspaceLoading : adminLoading}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-slate-100 transition hover:bg-white/20 disabled:opacity-50"
                  title="Actualiser"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${
                      (adminSelectedUser ? adminWorkspaceLoading : adminLoading)
                        ? 'animate-spin'
                        : ''
                    }`}
                  />
                  Actualiser
                </button>
                <button
                  type="button"
                  onClick={closeAdminModal}
                  className="cursor-pointer rounded p-1 text-slate-300 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 text-xs">
              {adminSelectedUser ? (
                adminWorkspaceLoading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-[#0d1f3c]" />
                    Chargement de l’espace de travail...
                  </div>
                ) : adminWorkspaceError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-semibold text-rose-700"
                  >
                    {adminWorkspaceError}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600">
                      <span>
                        Clients enregistrés :{' '}
                        <strong className="font-mono text-[#0d1f3c]">
                          {adminWorkspaceClients.length}
                        </strong>
                      </span>
                      <span>
                        Dernière sauvegarde :{' '}
                        <strong className="font-mono text-slate-700">
                          {adminWorkspaceUpdatedAt
                            ? formatDateTimeFR(adminWorkspaceUpdatedAt)
                            : 'Aucune donnée enregistrée'}
                        </strong>
                      </span>
                    </div>

                    {adminWorkspaceClients.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-slate-400">
                        Cet utilisateur n’a enregistré aucun client pour le moment.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {adminWorkspaceClients.map((c) => {
                          const st = computeAccountStatement(c);
                          return (
                            <div
                              key={c.id}
                              className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-4 py-3">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-bold text-[#0d1f3c]">
                                      {c.name}
                                    </span>
                                    {c.isClosed && c.closeDate ? (
                                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                                        Clôturé le {c.closeDate}
                                      </span>
                                    ) : c.endDateMode === 'fixed' && c.customEndDate ? (
                                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                                        Arrêté fixe au {c.customEndDate}
                                      </span>
                                    ) : (
                                      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200">
                                        Arrêté au {st.endDate}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                                    <span>
                                      Solde initial ({c.initialDate}) :{' '}
                                      <strong className="font-mono text-slate-700">
                                        {c.initialType === 'debit' ? '−' : '+'}
                                        {formatDT(c.initialAmount)}
                                      </strong>
                                    </span>
                                    <span>
                                      Taux déb. :{' '}
                                      <strong className="font-mono text-slate-700">
                                        {c.debitRateMode === 'variable'
                                          ? `TMM + ${formatPct(c.tmmMargin ?? 0, 2)}`
                                          : formatPct(c.debitRate, 2)}
                                      </strong>
                                    </span>
                                    <span>
                                      CPFD :{' '}
                                      <strong className="font-mono text-slate-700">
                                        {formatPct(c.cpfdRate, 3)}
                                      </strong>
                                    </span>
                                    <span>
                                      Comm. mvt :{' '}
                                      <strong className="font-mono text-slate-700">
                                        {formatPct(c.movementCommissionRate, 3)}
                                      </strong>
                                    </span>
                                  </div>
                                </div>

                                {st.valid && (
                                  <div className="flex items-center gap-3 text-right">
                                    <div>
                                      <div className="text-[10px] text-slate-400 uppercase">
                                        Agios TTC
                                      </div>
                                      <div className="font-mono text-xs font-bold text-rose-700 tabular-nums">
                                        {formatDT(st.totalAgiosTTC)}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[10px] text-slate-400 uppercase">
                                        Solde Net Final
                                      </div>
                                      <div
                                        className={`font-mono text-xs font-extrabold tabular-nums ${
                                          st.soldeNetFinal < 0
                                            ? 'text-rose-700'
                                            : 'text-emerald-700'
                                        }`}
                                      >
                                        {st.soldeNetFinal < 0 ? '−' : '+'}
                                        {formatDT(Math.abs(st.soldeNetFinal))}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>

                              {c.operations.length === 0 ? (
                                <div className="px-4 py-3 text-[11px] text-slate-400">
                                  Aucune opération enregistrée pour ce client.
                                </div>
                              ) : (
                                <div className="overflow-x-auto">
                                  <table className="w-full border-collapse text-[11px]">
                                    <thead>
                                      <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-semibold text-slate-500 uppercase">
                                        <th className="px-3 py-2 text-left">Date d’op.</th>
                                        <th className="px-3 py-2 text-left">Date valeur</th>
                                        <th className="px-3 py-2 text-left">Libellé</th>
                                        <th className="px-3 py-2 text-center">Nature</th>
                                        <th className="px-3 py-2 text-right">Montant (DT)</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {c.operations.map((op) => (
                                        <tr key={op.id}>
                                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-slate-500">
                                            {op.opDate}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-1.5 font-mono font-semibold text-slate-700">
                                            {op.valueDate}
                                          </td>
                                          <td className="px-3 py-1.5 text-slate-800">{op.label}</td>
                                          <td className="px-3 py-1.5 text-center">
                                            <span
                                              className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                                op.type === 'credit'
                                                  ? 'bg-emerald-50 text-emerald-700'
                                                  : 'bg-rose-50 text-rose-700'
                                              }`}
                                            >
                                              {op.type === 'credit' ? 'Crédit' : 'Débit'}
                                            </span>
                                          </td>
                                          <td
                                            className={`whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums ${
                                              op.type === 'credit'
                                                ? 'text-emerald-700'
                                                : 'text-rose-700'
                                            }`}
                                          >
                                            {formatDT(op.amount, false)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )
              ) : adminLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0d1f3c]" />
                  Chargement des comptes inscrits...
                </div>
              ) : adminError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-semibold text-rose-700"
                >
                  {adminError}
                </div>
              ) : adminUsers.length === 0 ? (
                <div className="py-10 text-center text-slate-400">
                  Aucun compte inscrit trouvé.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                        <th className="border-b border-slate-200 px-3 py-2.5 text-left">
                          Adresse e-mail
                        </th>
                        <th className="border-b border-slate-200 px-3 py-2.5 text-left">
                          Inscription
                        </th>
                        <th className="border-b border-slate-200 px-3 py-2.5 text-left">
                          Dernière connexion
                        </th>
                        <th className="border-b border-slate-200 px-3 py-2.5 text-right">
                          Espace
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/80">
                          <td className="px-3 py-2.5 font-medium text-slate-800">
                            {u.email || '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600 tabular-nums">
                            {formatDateTimeFR(u.created_at)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600 tabular-nums">
                            {formatDateTimeFR(u.last_sign_in_at)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => void fetchUserWorkspaceAdmin(u)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                Voir les données
                              </button>
                              <button
                                type="button"
                                disabled={impersonatingLoadingId === u.id}
                                onClick={() => void openImpersonatedInterface(u)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#0d1f3c] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#16305a] disabled:opacity-60"
                              >
                                {impersonatingLoadingId === u.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <ExternalLink className="h-3 w-3" />
                                )}
                                Ouvrir son interface
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
