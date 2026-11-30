import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  Building2,
  FileCheck2,
  Landmark,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  Percent,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { RevenuePage } from './pages/RevenuePage.tsx';
import { ExpensesPage } from './pages/ExpensesPage.tsx';
import { AccountingPage } from './pages/AccountingPage.tsx';
import { ChartOfAccountsPage } from './pages/ChartOfAccountsPage.tsx';
import { CashManagementPage } from './pages/CashManagementPage.tsx';
import { BankManagementPage } from './pages/BankManagementPage.tsx';
import { VatPage } from './pages/VatPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { MinistryIntegrationPage } from './pages/MinistryIntegrationPage.tsx';
import { SubmissionHistoryPage } from './pages/SubmissionHistoryPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { AuditLogsPage } from './pages/AuditLogsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

interface NavItem {
  id: string;
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', labelAr: 'لوحة التحكم', icon: LayoutDashboard, permission: 'dashboard.view' },
  { id: 'revenue', label: 'Revenue', labelAr: 'الإيرادات', icon: ArrowUpCircle, permission: 'revenue.view' },
  { id: 'expenses', label: 'Expenses', labelAr: 'المصروفات', icon: ArrowDownCircle, permission: 'expense.view' },
  { id: 'accounting', label: 'Accounting', labelAr: 'القيود المحاسبية', icon: BookOpen, permission: 'accounting.view' },
  { id: 'coa', label: 'Chart of Accounts', labelAr: 'دليل الحسابات', icon: ListTree, permission: 'accounting.view' },
  { id: 'cash', label: 'Cash Management', labelAr: 'إدارة النقدية', icon: Wallet, permission: 'cash.view' },
  { id: 'banks', label: 'Bank Management', labelAr: 'إدارة البنوك', icon: Landmark, permission: 'bank.view' },
  { id: 'vat', label: 'VAT', labelAr: 'ضريبة القيمة المضافة', icon: Percent, permission: 'vat.view' },
  { id: 'reports', label: 'Financial Reports', labelAr: 'التقارير المالية', icon: BarChart3, permission: 'reports.view' },
  { id: 'ministry', label: 'Ministry Integration', labelAr: 'ربط وزارة السياحة', icon: Building2, permission: 'ministry.view' },
  { id: 'submissions', label: 'Submission History', labelAr: 'سجل الإرسالات', icon: FileCheck2, permission: 'ministry.view' },
  { id: 'users', label: 'Users', labelAr: 'المستخدمون', icon: Users, permission: 'users.view' },
  { id: 'audit', label: 'Audit Logs', labelAr: 'سجل التدقيق', icon: Activity, permission: 'audit.view' },
  { id: 'settings', label: 'Settings', labelAr: 'الإعدادات', icon: Settings },
];

const SignInScreen: React.FC = () => {
  const { firebaseUser, signInWithGoogle, refreshProfile, logout, authError, loading } = useAuth();
  return (
    <div className="min-h-screen bg-[#0B162C] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-700/60 bg-white p-8 shadow-2xl space-y-6">
        <div className="space-y-2">
          <div className="text-xs font-medium text-emerald-700 tracking-wide">
            Al Khobar · Kingdom of Saudi Arabia
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Hotel Rona Financial Back-Office
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Double-entry general ledger, Saudi VAT accounting, treasury reconciliation, and Ministry of Tourism NTMP readiness platform.
          </p>
        </div>

        {authError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {authError}
          </div>
        )}

        {firebaseUser ? (
          <div className="space-y-3">
            <div className="text-xs text-slate-600">
              Signed in as <span className="font-medium text-slate-900">{firebaseUser.email}</span>
            </div>
            <button
              type="button"
              onClick={refreshProfile}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-3 rounded-lg bg-[#0B162C] px-5 py-3 text-sm font-medium text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{loading ? 'Syncing Session...' : 'Retry Session Sync'}</span>
            </button>
            <button
              type="button"
              onClick={logout}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out / Switch Account</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-3 rounded-lg bg-[#0B162C] px-5 py-3 text-sm font-medium text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>{loading ? 'Verifying Session...' : 'Sign in with Google Workspace'}</span>
          </button>
        )}

        <div className="border-t border-slate-100 pt-4 text-xs text-slate-500 space-y-1">
          <div>Currency: Saudi Riyal (SAR) · Timezone: Asia/Riyadh</div>
          <div>Protected by role-based access control and immutable audit logging.</div>
        </div>
      </div>
    </div>
  );
};

const WorkspaceShell: React.FC = () => {
  const { firebaseUser, profile, settings, loading, logout, hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isRtl = settings?.languagePreference === 'ar';
  useEffect(() => {
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = isRtl ? 'ar' : 'en';
  }, [isRtl]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Loading Hotel Rona Financial Back-Office...
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return <SignInScreen />;
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.permission || hasPermission(item.permission));

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardPage onNavigate={setActiveTab} />;
      case 'revenue':
        return <RevenuePage />;
      case 'expenses':
        return <ExpensesPage />;
      case 'accounting':
        return <AccountingPage />;
      case 'coa':
        return <ChartOfAccountsPage />;
      case 'cash':
        return <CashManagementPage />;
      case 'banks':
        return <BankManagementPage />;
      case 'vat':
        return <VatPage />;
      case 'reports':
        return <ReportsPage />;
      case 'ministry':
        return <MinistryIntegrationPage onNavigate={setActiveTab} />;
      case 'submissions':
        return <SubmissionHistoryPage onNavigate={setActiveTab} />;
      case 'users':
        return <UsersPage />;
      case 'audit':
        return <AuditLogsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage onNavigate={setActiveTab} />;
    }
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0B162C] text-slate-200 shrink-0 border-r border-slate-800">
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="text-base font-bold tracking-tight text-white">Hotel Rona</div>
          <div className="text-xs text-slate-400 mt-0.5">Al Khobar · Financial Back-Office</div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span className="truncate">{isRtl ? item.labelAr : item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs space-y-2">
          <div className="font-medium text-white truncate">{profile.fullName}</div>
          <div className="text-slate-400 truncate">{profile.roleName} · {profile.department}</div>
          <button
            type="button"
            onClick={logout}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0B162C] text-slate-200 flex flex-col h-full">
            <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800">
              <span className="font-bold text-white">Hotel Rona</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium ${
                      activeTab === item.id ? 'bg-emerald-600/20 text-emerald-300' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{isRtl ? item.labelAr : item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              Hotel Rona <span aria-hidden="true">/</span>{' '}
              <span className="font-medium text-slate-900">{currentNav?.label ?? 'Dashboard'}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
            <span className="hidden sm:inline whitespace-nowrap">SAR · Asia/Riyadh</span>
            <span className="hidden md:inline text-slate-300" aria-hidden="true">|</span>
            <span className="font-medium text-slate-900 whitespace-nowrap">{profile.roleName}</span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {renderContent()}
        </main>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceShell />
    </AuthProvider>
  );
}
