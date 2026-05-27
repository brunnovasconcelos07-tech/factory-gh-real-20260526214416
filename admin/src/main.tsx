import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Banknote,
  CalendarCheck,
  Dumbbell,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  WalletCards,
  XCircle
} from "lucide-react";
import "./styles.css";

const apiUrl = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8012";
const sessionStorageKey = "academy_factory_admin_session";
const pageSizeOptions = [10, 20, 50];

type UserRole = "owner" | "admin" | "coach" | "student";
type View = "plans" | "students" | "coaches" | "workouts" | "attendance" | "payments";

type User = { id: number; name: string; email: string; role: UserRole; is_active: boolean };
type Session = { access_token: string; token_type: string; user: User };
type LoginPayload = { email: string; password: string; mfa_code?: string };

type Plan = { id: number; name: string; price: string; duration_days: number; is_active: boolean };
type Student = { id: number; name: string; email: string | null; phone: string | null; plan_id: number | null; is_active: boolean };
type Coach = { id: number; name: string; email: string | null; specialization: string | null; is_active: boolean };
type Workout = { id: number; name: string; student_id: number; coach_id: number | null; notes: string | null; is_active: boolean };
type Attendance = { id: number; student_id: number; checked_in_at: string };
type Payment = { id: number; student_id: number; plan_id: number | null; amount: string; method: string; status: string; paid_at: string | null };

type Collections = {
  plans: Plan[];
  students: Student[];
  coaches: Coach[];
  workouts: Workout[];
  attendance: Attendance[];
  payments: Payment[];
};

type PaginationResponse<T> = {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
};

type PaginatedCollections = {
  plans: PaginationResponse<Plan>;
  students: PaginationResponse<Student>;
  coaches: PaginationResponse<Coach>;
  workouts: PaginationResponse<Workout>;
  attendance: PaginationResponse<Attendance>;
  payments: PaginationResponse<Payment>;
};

type QueryState = Record<View, string>;
type NumericState = Record<View, number>;
type SubmitMethod = "POST" | "PATCH";
type MutateMethod = "DELETE" | "PATCH";
type TableActionIcon = "edit" | "delete" | "cancel";
type TableActionVariant = "danger" | "warning" | "neutral";

type TableAction = {
  label: string;
  onClick: () => void;
  icon: TableActionIcon;
  variant?: TableActionVariant;
  disabled?: boolean;
};

type TableRow = {
  key: number | string;
  cells: Array<string | number>;
  actions?: TableAction[];
};

type SearchListProps = {
  query: string;
  onQueryChange: (value: string) => void;
  onSearch: () => void;
  onClear: () => void;
  page: number;
  pageSize: number;
  total: number;
  pages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  loading: boolean;
};

const initialCollections: Collections = {
  plans: [],
  students: [],
  coaches: [],
  workouts: [],
  attendance: [],
  payments: []
};

const initialQueryState: QueryState = {
  plans: "",
  students: "",
  coaches: "",
  workouts: "",
  attendance: "",
  payments: ""
};

const initialPageState: NumericState = {
  plans: 1,
  students: 1,
  coaches: 1,
  workouts: 1,
  attendance: 1,
  payments: 1
};

const initialPageSizeState: NumericState = {
  plans: 10,
  students: 10,
  coaches: 10,
  workouts: 10,
  attendance: 10,
  payments: 10
};

const viewRoles: Record<View, UserRole[]> = {
  plans: ["owner", "admin", "coach", "student"],
  students: ["owner", "admin", "coach"],
  coaches: ["owner", "admin", "coach"],
  workouts: ["owner", "admin", "coach"],
  attendance: ["owner", "admin", "coach"],
  payments: ["owner", "admin"]
};

const listPathByView: Record<View, string> = {
  plans: "/plans",
  students: "/students",
  coaches: "/coaches",
  workouts: "/workouts",
  attendance: "/attendance",
  payments: "/payments"
};

const searchPathByView: Record<View, string> = {
  plans: "/plans/search",
  students: "/students/search",
  coaches: "/coaches/search",
  workouts: "/workouts/search",
  attendance: "/attendance/search",
  payments: "/payments/search"
};

const activeOnlyViews = new Set<View>(["plans", "students", "coaches", "workouts"]);

class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function emptyPage<T>(pageSize = 10): PaginationResponse<T> {
  return { items: [], total: 0, page: 1, page_size: pageSize, pages: 1 };
}

function initialPaginatedCollections(): PaginatedCollections {
  return {
    plans: emptyPage<Plan>(),
    students: emptyPage<Student>(),
    coaches: emptyPage<Coach>(),
    workouts: emptyPage<Workout>(),
    attendance: emptyPage<Attendance>(),
    payments: emptyPage<Payment>()
  };
}

function readSession(): Session | null {
  const raw = window.localStorage.getItem(sessionStorageKey);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Session;
  } catch {
    return null;
  }
}

function saveSession(session: Session | null): void {
  if (!session) {
    window.localStorage.removeItem(sessionStorageKey);
    return;
  }
  window.localStorage.setItem(sessionStorageKey, JSON.stringify(session));
}

async function request<T>(path: string, token?: string | null, options?: RequestInit): Promise<T> {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers ?? {})
    }
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: response.statusText }));
    const message = typeof body.detail === "string" ? body.detail : "Erro ao processar requisicao";
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

function App() {
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [view, setView] = useState<View>("plans");
  const [data, setData] = useState<Collections>(initialCollections);
  const [pages, setPages] = useState<PaginatedCollections>(() => initialPaginatedCollections());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [queryInputs, setQueryInputs] = useState<QueryState>(initialQueryState);
  const [queries, setQueries] = useState<QueryState>(initialQueryState);
  const [pageByView, setPageByView] = useState<NumericState>(initialPageState);
  const [pageSizeByView, setPageSizeByView] = useState<NumericState>(initialPageSizeState);
  const [attendanceStudentFilter, setAttendanceStudentFilter] = useState<number | null>(null);

  const allowedViews = useMemo(
    () => (Object.keys(viewRoles) as View[]).filter((item) => session && viewRoles[item].includes(session.user.role)),
    [session]
  );

  const currentQuery = queries[view];
  const currentPage = pageByView[view];
  const currentPageSize = pageSizeByView[view];

  useEffect(() => {
    if (!session) return;
    if (!viewRoles[view].includes(session.user.role)) {
      setView(allowedViews[0] ?? "plans");
    }
  }, [allowedViews, session, view]);

  useEffect(() => {
    if (!session) return;
    void loadReferences();
  }, [session?.access_token, session?.user.role]);

  useEffect(() => {
    if (!session) return;
    if (!canAccess(view, session)) return;
    void loadViewPage(view);
  }, [session?.access_token, session?.user.role, view, currentQuery, currentPage, currentPageSize, attendanceStudentFilter]);

  async function login(payload: LoginPayload) {
    setLoginLoading(true);
    setLoginError(null);
    try {
      const auth = await request<Session>("/auth/login", null, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setSession(auth);
      saveSession(auth);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Falha no login");
    } finally {
      setLoginLoading(false);
    }
  }

  function logout() {
    setSession(null);
    saveSession(null);
    setError(null);
    setData(initialCollections);
    setPages(initialPaginatedCollections());
    setQueries(initialQueryState);
    setQueryInputs(initialQueryState);
    setPageByView(initialPageState);
    setPageSizeByView(initialPageSizeState);
    setAttendanceStudentFilter(null);
  }

  async function loadReferences() {
    if (!session) return;
    setError(null);

    const loads: Array<{ key: keyof Collections; path: string; allowed: boolean }> = (Object.keys(listPathByView) as View[]).map((key) => ({
      key,
      path: listPathByView[key],
      allowed: canAccess(key, session)
    }));

    try {
      const entries = await Promise.all(
        loads.map(async (load) => {
          if (!load.allowed) return [load.key, []] as const;
          try {
            const payload = await request<unknown[]>(load.path, session.access_token);
            return [load.key, payload] as const;
          } catch (err) {
            if (err instanceof ApiError && err.status === 403) {
              return [load.key, []] as const;
            }
            throw err;
          }
        })
      );

      const next: Collections = { ...initialCollections };
      for (const [key, payload] of entries) {
        next[key] = payload as never[];
      }
      setData(next);
    } catch (err) {
      handleApiFailure(err, "Falha ao carregar dados base");
    }
  }

  async function loadViewPage(targetView: View) {
    if (!session) return;
    if (!canAccess(targetView, session)) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(pageByView[targetView]));
      params.set("page_size", String(pageSizeByView[targetView]));
      if (activeOnlyViews.has(targetView)) {
        params.set("active_only", "true");
      }
      if (targetView === "attendance") {
        if (attendanceStudentFilter) params.set("student_id", String(attendanceStudentFilter));
      } else {
        const query = queries[targetView].trim();
        if (query) params.set("q", query);
      }

      const path = `${searchPathByView[targetView]}?${params.toString()}`;
      switch (targetView) {
        case "plans": {
          const response = await request<PaginationResponse<Plan>>(path, session.access_token);
          storePageResponse("plans", response);
          break;
        }
        case "students": {
          const response = await request<PaginationResponse<Student>>(path, session.access_token);
          storePageResponse("students", response);
          break;
        }
        case "coaches": {
          const response = await request<PaginationResponse<Coach>>(path, session.access_token);
          storePageResponse("coaches", response);
          break;
        }
        case "workouts": {
          const response = await request<PaginationResponse<Workout>>(path, session.access_token);
          storePageResponse("workouts", response);
          break;
        }
        case "attendance": {
          const response = await request<PaginationResponse<Attendance>>(path, session.access_token);
          storePageResponse("attendance", response);
          break;
        }
        case "payments": {
          const response = await request<PaginationResponse<Payment>>(path, session.access_token);
          storePageResponse("payments", response);
          break;
        }
      }
    } catch (err) {
      handleApiFailure(err, "Falha ao carregar listagem");
    } finally {
      setLoading(false);
    }
  }

  function storePageResponse<K extends keyof PaginatedCollections>(key: K, response: PaginatedCollections[K]) {
    if (response.page > response.pages) {
      setPageByView((current) => ({ ...current, [key]: response.pages }));
      return;
    }
    setPages((current) => ({ ...current, [key]: response }));
  }

  async function persist(path: string, payload: Record<string, unknown>, method: SubmitMethod = "POST"): Promise<boolean> {
    if (!session) return false;
    setSaving(true);
    setError(null);
    try {
      await request(path, session.access_token, { method, body: JSON.stringify(payload) });
      await loadReferences();
      await loadViewPage(view);
      return true;
    } catch (err) {
      handleApiFailure(err, "Falha ao salvar");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function mutate(path: string, method: MutateMethod = "DELETE"): Promise<boolean> {
    if (!session) return false;
    setSaving(true);
    setError(null);
    try {
      await request(path, session.access_token, { method });
      await loadReferences();
      await loadViewPage(view);
      return true;
    } catch (err) {
      handleApiFailure(err, "Falha ao alterar registro");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function handleApiFailure(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 401) {
      logout();
      setLoginError("Sessao expirada. Entre novamente.");
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  }

  function applySearch(targetView: View) {
    setPageByView((current) => ({ ...current, [targetView]: 1 }));
    setQueries((current) => ({ ...current, [targetView]: queryInputs[targetView].trim() }));
  }

  function clearSearch(targetView: View) {
    setPageByView((current) => ({ ...current, [targetView]: 1 }));
    setQueryInputs((current) => ({ ...current, [targetView]: "" }));
    setQueries((current) => ({ ...current, [targetView]: "" }));
  }

  function setPage(targetView: View, page: number) {
    setPageByView((current) => ({ ...current, [targetView]: Math.max(1, page) }));
  }

  function setPageSize(targetView: View, pageSize: number) {
    setPageSizeByView((current) => ({ ...current, [targetView]: pageSize }));
    setPageByView((current) => ({ ...current, [targetView]: 1 }));
  }

  function getListProps(targetView: View): SearchListProps {
    const pageResponse = pages[targetView];
    return {
      query: queryInputs[targetView],
      onQueryChange: (value) => setQueryInputs((current) => ({ ...current, [targetView]: value })),
      onSearch: () => applySearch(targetView),
      onClear: () => clearSearch(targetView),
      page: pageByView[targetView],
      pageSize: pageSizeByView[targetView],
      total: pageResponse.total,
      pages: pageResponse.pages,
      onPageChange: (value) => setPage(targetView, value),
      onPageSizeChange: (value) => setPageSize(targetView, value),
      loading
    };
  }

  const stats = useMemo(
    () => [
      { label: "Planos", value: pages.plans.total || data.plans.length },
      { label: "Alunos", value: pages.students.total || data.students.length },
      { label: "Treinos", value: pages.workouts.total || data.workouts.length },
      { label: "Pagamentos", value: pages.payments.total || data.payments.length }
    ],
    [data, pages]
  );

  if (!session) {
    return <LoginScreen loading={loginLoading} error={loginError} onLogin={login} />;
  }

  return (
    <main className="app">
      <aside>
        <strong>Factory GH Real Test</strong>
        <p className="profile">
          {session.user.name} ({session.user.role})
        </p>
        <nav>
          {allowedViews.includes("plans") && (
            <button className={view === "plans" ? "active" : ""} onClick={() => setView("plans")}>
              <WalletCards size={18} /> Planos
            </button>
          )}
          {allowedViews.includes("students") && (
            <button className={view === "students" ? "active" : ""} onClick={() => setView("students")}>
              <Users size={18} /> Alunos
            </button>
          )}
          {allowedViews.includes("coaches") && (
            <button className={view === "coaches" ? "active" : ""} onClick={() => setView("coaches")}>
              <Activity size={18} /> Professores
            </button>
          )}
          {allowedViews.includes("workouts") && (
            <button className={view === "workouts" ? "active" : ""} onClick={() => setView("workouts")}>
              <Dumbbell size={18} /> Treinos
            </button>
          )}
          {allowedViews.includes("attendance") && (
            <button className={view === "attendance" ? "active" : ""} onClick={() => setView("attendance")}>
              <CalendarCheck size={18} /> Presenca
            </button>
          )}
          {allowedViews.includes("payments") && (
            <button className={view === "payments" ? "active" : ""} onClick={() => setView("payments")}>
              <Banknote size={18} /> Pagamentos
            </button>
          )}
        </nav>
        <button className="logout" onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </aside>

      <section>
        <header className="contentHeader">
          <div>
            <h1>Painel administrativo</h1>
            <p>API: {apiUrl}</p>
          </div>
          <button className="iconButton" onClick={() => void loadViewPage(view)} disabled={loading}>
            {loading ? <Loader2 className="spin" size={18} /> : <RefreshCw size={18} />}
            Atualizar
          </button>
        </header>

        <div className="stats">
          {stats.map((item) => (
            <article key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </article>
          ))}
        </div>

        {error && <div className="error">{error}</div>}

        {view === "plans" && (
          <PlansView
            plans={pages.plans.items}
            listProps={getListProps("plans")}
            saving={saving}
            onPersist={persist}
            onMutate={mutate}
          />
        )}
        {view === "students" && (
          <StudentsView
            students={pages.students.items}
            plans={data.plans}
            listProps={getListProps("students")}
            saving={saving}
            onPersist={persist}
            onMutate={mutate}
          />
        )}
        {view === "coaches" && (
          <CoachesView
            coaches={pages.coaches.items}
            listProps={getListProps("coaches")}
            saving={saving}
            onPersist={persist}
            onMutate={mutate}
          />
        )}
        {view === "workouts" && (
          <WorkoutsView
            workouts={pages.workouts.items}
            students={data.students}
            coaches={data.coaches}
            listProps={getListProps("workouts")}
            saving={saving}
            onPersist={persist}
            onMutate={mutate}
          />
        )}
        {view === "attendance" && (
          <AttendanceView
            attendance={pages.attendance.items}
            students={data.students}
            listProps={getListProps("attendance")}
            saving={saving}
            studentFilter={attendanceStudentFilter}
            onStudentFilterChange={(value) => {
              setAttendanceStudentFilter(value);
              setPageByView((current) => ({ ...current, attendance: 1 }));
            }}
            onPersist={persist}
            onMutate={mutate}
          />
        )}
        {view === "payments" && (
          <PaymentsView
            payments={pages.payments.items}
            students={data.students}
            plans={data.plans}
            listProps={getListProps("payments")}
            saving={saving}
            onPersist={persist}
            onMutate={mutate}
          />
        )}
      </section>
    </main>
  );
}

function LoginScreen({
  loading,
  error,
  onLogin
}: {
  loading: boolean;
  error: string | null;
  onLogin: (payload: LoginPayload) => Promise<void>;
}) {
  const [email, setEmail] = useState("admin@powergym.com");
  const [password, setPassword] = useState("Admin#2026!");
  const [mfaCode, setMfaCode] = useState("");

  return (
    <main className="loginPage">
      <section className="loginCard">
        <h1>Factory GH Real Test</h1>
        <p>Entre com seu usuario administrativo.</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void onLogin({ email, password, mfa_code: mfaCode.trim() || undefined });
          }}
        >
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="Email" required />
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            placeholder="Senha"
            required
          />
          <input
            value={mfaCode}
            onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            type="text"
            inputMode="numeric"
            pattern="\d{6}"
            placeholder="Codigo MFA (opcional)"
          />
          <button className="submit" disabled={loading}>
            {loading ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
            Entrar
          </button>
        </form>
        {error && <div className="error">{error}</div>}
      </section>
    </main>
  );
}

function PlansView({
  plans,
  listProps,
  saving,
  onPersist,
  onMutate
}: {
  plans: Plan[];
  listProps: SearchListProps;
  saving: boolean;
  onPersist: (path: string, payload: Record<string, unknown>, method?: SubmitMethod) => Promise<boolean>;
  onMutate: (path: string, method?: MutateMethod) => Promise<boolean>;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [durationDays, setDurationDays] = useState("30");
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setEditingId(null);
    setName("");
    setPrice("");
    setDurationDays("30");
    setFormError(null);
  }

  function startEdit(plan: Plan) {
    setEditingId(plan.id);
    setName(plan.name);
    setPrice(String(plan.price));
    setDurationDays(String(plan.duration_days));
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedPrice = Number(price);
    const parsedDays = Number(durationDays);
    if (name.trim().length < 2) {
      setFormError("Nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError("Preco invalido.");
      return;
    }
    if (!Number.isInteger(parsedDays) || parsedDays <= 0) {
      setFormError("Duracao em dias invalida.");
      return;
    }

    const ok = await onPersist(
      editingId ? `/plans/${editingId}` : "/plans",
      { name: name.trim(), price: parsedPrice, duration_days: parsedDays },
      editingId ? "PATCH" : "POST"
    );
    if (ok) reset();
  }

  const rows: TableRow[] = plans.map((item) => ({
    key: item.id,
    cells: [item.name, money(item.price), item.duration_days, item.is_active ? "Sim" : "Nao"],
    actions: [
      { label: "Editar", icon: "edit", variant: "neutral", onClick: () => startEdit(item), disabled: saving },
      ...(item.is_active
        ? [{ label: "Desativar", icon: "delete" as const, variant: "danger" as const, onClick: () => void onMutate(`/plans/${item.id}`), disabled: saving }]
        : [])
    ]
  }));

  return (
    <ModulePanel title="Planos">
      <form onSubmit={handleSubmit}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome do plano" required />
        <input value={price} onChange={(event) => setPrice(event.target.value)} placeholder="Preco" type="number" min="0.01" step="0.01" required />
        <input
          value={durationDays}
          onChange={(event) => setDurationDays(event.target.value)}
          placeholder="Dias"
          type="number"
          min="1"
          required
        />
        <SubmitButton saving={saving} label={editingId ? "Salvar" : "Criar"} />
        {editingId && (
          <button type="button" className="rowAction neutral" onClick={reset} disabled={saving}>
            Cancelar
          </button>
        )}
      </form>
      {formError && <div className="error">{formError}</div>}
      <TableSearch listProps={listProps} placeholder="Buscar por nome..." />
      <DataTable headers={["Nome", "Preco", "Dias", "Ativo"]} rows={rows} />
      <PaginationControl listProps={listProps} />
    </ModulePanel>
  );
}

function StudentsView({
  students,
  plans,
  listProps,
  saving,
  onPersist,
  onMutate
}: {
  students: Student[];
  plans: Plan[];
  listProps: SearchListProps;
  saving: boolean;
  onPersist: (path: string, payload: Record<string, unknown>, method?: SubmitMethod) => Promise<boolean>;
  onMutate: (path: string, method?: MutateMethod) => Promise<boolean>;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [planId, setPlanId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setEditingId(null);
    setName("");
    setEmail("");
    setPhone("");
    setPlanId("");
    setFormError(null);
  }

  function startEdit(student: Student) {
    setEditingId(student.id);
    setName(student.name);
    setEmail(student.email ?? "");
    setPhone(student.phone ?? "");
    setPlanId(student.plan_id ? String(student.plan_id) : "");
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setFormError("Nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    if (trimmedEmail && !isEmail(trimmedEmail)) {
      setFormError("Email invalido.");
      return;
    }

    const payload = {
      name: trimmedName,
      email: trimmedEmail || null,
      phone: phone.trim() || null,
      plan_id: planId ? Number(planId) : null
    };
    const ok = await onPersist(editingId ? `/students/${editingId}` : "/students", payload, editingId ? "PATCH" : "POST");
    if (ok) reset();
  }

  const rows: TableRow[] = students.map((item) => ({
    key: item.id,
    cells: [
      item.name,
      item.email ?? "-",
      item.phone ?? "-",
      plans.find((plan) => plan.id === item.plan_id)?.name ?? "-",
      item.is_active ? "Sim" : "Nao"
    ],
    actions: [
      { label: "Editar", icon: "edit", variant: "neutral", onClick: () => startEdit(item), disabled: saving },
      ...(item.is_active
        ? [
            {
              label: "Desativar",
              icon: "delete" as const,
              variant: "danger" as const,
              onClick: () => void onMutate(`/students/${item.id}`),
              disabled: saving
            }
          ]
        : [])
    ]
  }));

  return (
    <ModulePanel title="Alunos">
      <form onSubmit={handleSubmit}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome" required />
        <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email" type="email" />
        <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Telefone" />
        <select value={planId} onChange={(event) => setPlanId(event.target.value)}>
          <option value="">Sem plano</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
        <SubmitButton saving={saving} label={editingId ? "Salvar" : "Criar"} />
        {editingId && (
          <button type="button" className="rowAction neutral" onClick={reset} disabled={saving}>
            Cancelar
          </button>
        )}
      </form>
      {formError && <div className="error">{formError}</div>}
      <TableSearch listProps={listProps} placeholder="Buscar por nome, email ou telefone..." />
      <DataTable headers={["Nome", "Email", "Telefone", "Plano", "Ativo"]} rows={rows} />
      <PaginationControl listProps={listProps} />
    </ModulePanel>
  );
}

function CoachesView({
  coaches,
  listProps,
  saving,
  onPersist,
  onMutate
}: {
  coaches: Coach[];
  listProps: SearchListProps;
  saving: boolean;
  onPersist: (path: string, payload: Record<string, unknown>, method?: SubmitMethod) => Promise<boolean>;
  onMutate: (path: string, method?: MutateMethod) => Promise<boolean>;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setEditingId(null);
    setName("");
    setEmail("");
    setSpecialization("");
    setFormError(null);
  }

  function startEdit(coach: Coach) {
    setEditingId(coach.id);
    setName(coach.name);
    setEmail(coach.email ?? "");
    setSpecialization(coach.specialization ?? "");
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setFormError("Nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    if (trimmedEmail && !isEmail(trimmedEmail)) {
      setFormError("Email invalido.");
      return;
    }
    const payload = {
      name: trimmedName,
      email: trimmedEmail || null,
      specialization: specialization.trim() || null
    };
    const ok = await onPersist(editingId ? `/coaches/${editingId}` : "/coaches", payload, editingId ? "PATCH" : "POST");
    if (ok) reset();
  }

  const rows: TableRow[] = coaches.map((item) => ({
    key: item.id,
    cells: [item.name, item.email ?? "-", item.specialization ?? "-", item.is_active ? "Sim" : "Nao"],
    actions: [
      { label: "Editar", icon: "edit", variant: "neutral", onClick: () => startEdit(item), disabled: saving },
      ...(item.is_active
        ? [
            {
              label: "Desativar",
              icon: "delete" as const,
              variant: "danger" as const,
              onClick: () => void onMutate(`/coaches/${item.id}`),
              disabled: saving
            }
          ]
        : [])
    ]
  }));

  return (
    <ModulePanel title="Professores">
      <form onSubmit={handleSubmit}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome" required />
        <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email" type="email" />
        <input value={specialization} onChange={(event) => setSpecialization(event.target.value)} placeholder="Especialidade" />
        <SubmitButton saving={saving} label={editingId ? "Salvar" : "Criar"} />
        {editingId && (
          <button type="button" className="rowAction neutral" onClick={reset} disabled={saving}>
            Cancelar
          </button>
        )}
      </form>
      {formError && <div className="error">{formError}</div>}
      <TableSearch listProps={listProps} placeholder="Buscar por nome, email ou especialidade..." />
      <DataTable headers={["Nome", "Email", "Especialidade", "Ativo"]} rows={rows} />
      <PaginationControl listProps={listProps} />
    </ModulePanel>
  );
}

function WorkoutsView({
  workouts,
  students,
  coaches,
  listProps,
  saving,
  onPersist,
  onMutate
}: {
  workouts: Workout[];
  students: Student[];
  coaches: Coach[];
  listProps: SearchListProps;
  saving: boolean;
  onPersist: (path: string, payload: Record<string, unknown>, method?: SubmitMethod) => Promise<boolean>;
  onMutate: (path: string, method?: MutateMethod) => Promise<boolean>;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [coachId, setCoachId] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setEditingId(null);
    setName("");
    setStudentId("");
    setCoachId("");
    setNotes("");
    setFormError(null);
  }

  function startEdit(workout: Workout) {
    setEditingId(workout.id);
    setName(workout.name);
    setStudentId(String(workout.student_id));
    setCoachId(workout.coach_id ? String(workout.coach_id) : "");
    setNotes(workout.notes ?? "");
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const parsedStudentId = Number(studentId);
    if (trimmedName.length < 2) {
      setFormError("Nome do treino invalido.");
      return;
    }
    if (!Number.isInteger(parsedStudentId) || parsedStudentId <= 0) {
      setFormError("Aluno obrigatorio.");
      return;
    }
    if (coachId && (!Number.isInteger(Number(coachId)) || Number(coachId) <= 0)) {
      setFormError("Professor invalido.");
      return;
    }

    const payload = {
      name: trimmedName,
      student_id: parsedStudentId,
      coach_id: coachId ? Number(coachId) : null,
      notes: notes.trim() || null
    };
    const ok = await onPersist(editingId ? `/workouts/${editingId}` : "/workouts", payload, editingId ? "PATCH" : "POST");
    if (ok) reset();
  }

  const rows: TableRow[] = workouts.map((item) => ({
    key: item.id,
    cells: [
      item.name,
      students.find((student) => student.id === item.student_id)?.name ?? item.student_id,
      coaches.find((coach) => coach.id === item.coach_id)?.name ?? "-",
      item.notes ?? "-",
      item.is_active ? "Sim" : "Nao"
    ],
    actions: [
      { label: "Editar", icon: "edit", variant: "neutral", onClick: () => startEdit(item), disabled: saving },
      ...(item.is_active
        ? [
            {
              label: "Desativar",
              icon: "delete" as const,
              variant: "danger" as const,
              onClick: () => void onMutate(`/workouts/${item.id}`),
              disabled: saving
            }
          ]
        : [])
    ]
  }));

  return (
    <ModulePanel title="Treinos">
      <form onSubmit={handleSubmit}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome do treino" required />
        <select value={studentId} onChange={(event) => setStudentId(event.target.value)} required>
          <option value="">Aluno</option>
          {students.map((student) => (
            <option key={student.id} value={student.id}>
              {student.name}
            </option>
          ))}
        </select>
        <select value={coachId} onChange={(event) => setCoachId(event.target.value)}>
          <option value="">Professor</option>
          {coaches.map((coach) => (
            <option key={coach.id} value={coach.id}>
              {coach.name}
            </option>
          ))}
        </select>
        <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Observacoes" />
        <SubmitButton saving={saving} label={editingId ? "Salvar" : "Criar"} />
        {editingId && (
          <button type="button" className="rowAction neutral" onClick={reset} disabled={saving}>
            Cancelar
          </button>
        )}
      </form>
      {formError && <div className="error">{formError}</div>}
      <TableSearch listProps={listProps} placeholder="Buscar por nome ou observacao..." />
      <DataTable headers={["Treino", "Aluno", "Professor", "Observacoes", "Ativo"]} rows={rows} />
      <PaginationControl listProps={listProps} />
    </ModulePanel>
  );
}

function AttendanceView({
  attendance,
  students,
  listProps,
  saving,
  studentFilter,
  onStudentFilterChange,
  onPersist,
  onMutate
}: {
  attendance: Attendance[];
  students: Student[];
  listProps: SearchListProps;
  saving: boolean;
  studentFilter: number | null;
  onStudentFilterChange: (studentId: number | null) => void;
  onPersist: (path: string, payload: Record<string, unknown>, method?: SubmitMethod) => Promise<boolean>;
  onMutate: (path: string, method?: MutateMethod) => Promise<boolean>;
}) {
  const [studentId, setStudentId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedStudentId = Number(studentId);
    if (!Number.isInteger(parsedStudentId) || parsedStudentId <= 0) {
      setFormError("Aluno obrigatorio.");
      return;
    }
    const ok = await onPersist("/attendance/check-in", { student_id: parsedStudentId }, "POST");
    if (ok) {
      setStudentId("");
      setFormError(null);
    }
  }

  const rows: TableRow[] = attendance.map((item) => ({
    key: item.id,
    cells: [students.find((student) => student.id === item.student_id)?.name ?? item.student_id, new Date(item.checked_in_at).toLocaleString()],
    actions: [
      {
        label: "Remover",
        icon: "delete",
        variant: "danger",
        onClick: () => void onMutate(`/attendance/${item.id}`),
        disabled: saving
      }
    ]
  }));

  return (
    <ModulePanel title="Presenca">
      <form onSubmit={handleSubmit}>
        <select value={studentId} onChange={(event) => setStudentId(event.target.value)} required>
          <option value="">Aluno</option>
          {students.map((student) => (
            <option key={student.id} value={student.id}>
              {student.name}
            </option>
          ))}
        </select>
        <SubmitButton saving={saving} label="Check-in" />
      </form>
      {formError && <div className="error">{formError}</div>}
      <div className="filterRow">
        <select
          value={studentFilter ? String(studentFilter) : ""}
          onChange={(event) => onStudentFilterChange(event.target.value ? Number(event.target.value) : null)}
        >
          <option value="">Todos os alunos</option>
          {students.map((student) => (
            <option key={student.id} value={student.id}>
              {student.name}
            </option>
          ))}
        </select>
        <button type="button" className="rowAction neutral" onClick={() => onStudentFilterChange(null)} disabled={listProps.loading}>
          Limpar filtro
        </button>
      </div>
      <DataTable headers={["Aluno", "Data"]} rows={rows} />
      <PaginationControl listProps={listProps} />
    </ModulePanel>
  );
}

function PaymentsView({
  payments,
  students,
  plans,
  listProps,
  saving,
  onPersist,
  onMutate
}: {
  payments: Payment[];
  students: Student[];
  plans: Plan[];
  listProps: SearchListProps;
  saving: boolean;
  onPersist: (path: string, payload: Record<string, unknown>, method?: SubmitMethod) => Promise<boolean>;
  onMutate: (path: string, method?: MutateMethod) => Promise<boolean>;
}) {
  const [studentId, setStudentId] = useState("");
  const [planId, setPlanId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("pix");
  const [status, setStatus] = useState("paid");
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedStudentId = Number(studentId);
    const parsedAmount = Number(amount);
    if (!Number.isInteger(parsedStudentId) || parsedStudentId <= 0) {
      setFormError("Aluno obrigatorio.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError("Valor invalido.");
      return;
    }
    const ok = await onPersist(
      "/payments",
      {
        student_id: parsedStudentId,
        plan_id: planId ? Number(planId) : null,
        amount: parsedAmount,
        method,
        status
      },
      "POST"
    );
    if (ok) {
      setStudentId("");
      setPlanId("");
      setAmount("");
      setMethod("pix");
      setStatus("paid");
      setFormError(null);
    }
  }

  const rows: TableRow[] = payments.map((item) => ({
    key: item.id,
    cells: [
      students.find((student) => student.id === item.student_id)?.name ?? item.student_id,
      plans.find((plan) => plan.id === item.plan_id)?.name ?? "-",
      money(item.amount),
      item.method,
      item.status
    ],
    actions:
      item.status !== "cancelled"
        ? [
            {
              label: "Cancelar",
              icon: "cancel",
              variant: "warning",
              onClick: () => void onMutate(`/payments/${item.id}/cancel`, "PATCH"),
              disabled: saving
            }
          ]
        : []
  }));

  return (
    <ModulePanel title="Pagamentos">
      <form onSubmit={handleSubmit}>
        <select value={studentId} onChange={(event) => setStudentId(event.target.value)} required>
          <option value="">Aluno</option>
          {students.map((student) => (
            <option key={student.id} value={student.id}>
              {student.name}
            </option>
          ))}
        </select>
        <select value={planId} onChange={(event) => setPlanId(event.target.value)}>
          <option value="">Plano</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Valor" type="number" min="0.01" step="0.01" required />
        <select value={method} onChange={(event) => setMethod(event.target.value)}>
          <option value="cash">Dinheiro</option>
          <option value="pix">Pix</option>
          <option value="debit">Debito</option>
          <option value="credit">Credito</option>
        </select>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="paid">Pago</option>
          <option value="pending">Pendente</option>
          <option value="cancelled">Cancelado</option>
        </select>
        <SubmitButton saving={saving} label="Criar" />
      </form>
      {formError && <div className="error">{formError}</div>}
      <TableSearch listProps={listProps} placeholder="Buscar por metodo ou status..." />
      <DataTable headers={["Aluno", "Plano", "Valor", "Metodo", "Status"]} rows={rows} />
      <PaginationControl listProps={listProps} />
    </ModulePanel>
  );
}

function ModulePanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="modulePanel">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

function TableSearch({ listProps, placeholder }: { listProps: SearchListProps; placeholder: string }) {
  return (
    <div className="toolbar">
      <form
        className="searchForm"
        onSubmit={(event) => {
          event.preventDefault();
          listProps.onSearch();
        }}
      >
        <div className="searchInput">
          <Search size={16} />
          <input value={listProps.query} onChange={(event) => listProps.onQueryChange(event.target.value)} placeholder={placeholder} />
        </div>
        <button type="submit" className="rowAction neutral" disabled={listProps.loading}>
          Buscar
        </button>
        <button type="button" className="rowAction neutral" disabled={listProps.loading} onClick={listProps.onClear}>
          Limpar
        </button>
      </form>
    </div>
  );
}

function PaginationControl({ listProps }: { listProps: SearchListProps }) {
  const safePages = Math.max(1, listProps.pages);
  return (
    <div className="pagination">
      <span>Total: {listProps.total}</span>
      <div className="pageButtons">
        <button className="rowAction neutral" disabled={listProps.loading || listProps.page <= 1} onClick={() => listProps.onPageChange(listProps.page - 1)}>
          Anterior
        </button>
        <span>
          Pagina {listProps.page} de {safePages}
        </span>
        <button
          className="rowAction neutral"
          disabled={listProps.loading || listProps.page >= safePages}
          onClick={() => listProps.onPageChange(listProps.page + 1)}
        >
          Proxima
        </button>
      </div>
      <div className="pageSize">
        <span>Itens:</span>
        <select value={listProps.pageSize} onChange={(event) => listProps.onPageSizeChange(Number(event.target.value))}>
          {pageSizeOptions.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function DataTable({ headers, rows }: { headers: string[]; rows: TableRow[] }) {
  return (
    <div className="tableWrap">
      <table>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header}>{header}</th>
            ))}
            <th>Acoes</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={headers.length + 1}>Nenhum registro.</td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => (
                <td key={`${row.key}-${index}`}>{cell}</td>
              ))}
              <td>
                <div className="actions">
                  {row.actions?.map((action) => (
                    <button
                      key={action.label}
                      className={`rowAction ${action.variant ?? "danger"}`}
                      onClick={action.onClick}
                      disabled={action.disabled}
                    >
                      {action.icon === "edit" && <Pencil size={14} />}
                      {action.icon === "delete" && <Trash2 size={14} />}
                      {action.icon === "cancel" && <XCircle size={14} />}
                      {action.label}
                    </button>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SubmitButton({ saving, label = "Criar" }: { saving: boolean; label?: string }) {
  return (
    <button className="submit" disabled={saving}>
      {saving ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
      {label}
    </button>
  );
}

function money(value: string | number) {
  return Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function canAccess(view: View, session: Session): boolean {
  return viewRoles[view].includes(session.user.role);
}

createRoot(document.getElementById("root")!).render(<App />);
