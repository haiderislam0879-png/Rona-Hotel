import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Shield, UserCheck, UserX } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const UsersPage: React.FC = () => {
  const { profile, hasPermission } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'users' | 'roles' | 'security'>('users');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', fullName: '', department: 'Finance & Accounting', roleId: '' });
  const [newPin, setNewPin] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [uRes, rRes] = await Promise.all([
        apiFetch<{ users: any[]; invites: any[] }>('/api/users'),
        apiFetch<{ roles: any[]; permissions: any[] }>('/api/roles'),
      ]);
      setUsers(uRes.users);
      setInvites(uRes.invites);
      setRoles(rRes.roles);
      setPermissions(rRes.permissions);
      if (rRes.roles.length > 0 && !inviteForm.roleId) {
        const acctRole = rRes.roles.find((r) => r.name === 'Accountant') || rRes.roles[0];
        setInviteForm((p) => ({ ...p, roleId: String(acctRole.id) }));
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [inviteForm.roleId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/users/invite', {
        method: 'POST',
        body: JSON.stringify({ ...inviteForm, roleId: Number(inviteForm.roleId) }),
      });
      setShowInviteModal(false);
      setInviteForm((p) => ({ ...p, email: '', fullName: '' }));
      setMessage('Staff invitation & pre-assigned role saved. When they sign in with Google, their role will apply automatically.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdateUser = async (id: number, patch: any) => {
    setError(null);
    try {
      await apiFetch(`/api/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setMessage('User access updated.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleTogglePermission = async (role: any, permId: number) => {
    if (role.name === 'Administrator') return;
    const has = role.permissionIds.includes(permId);
    const nextIds = has ? role.permissionIds.filter((id: number) => id !== permId) : [...role.permissionIds, permId];
    try {
      await apiFetch(`/api/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionIds: nextIds }),
      });
      setMessage(`Updated permissions for ${role.name}.`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/users/approval-pin', {
        method: 'POST',
        body: JSON.stringify({ pin: newPin }),
      });
      setNewPin('');
      setMessage('Supervisor approval PIN hashed (scrypt) and saved.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="User Management & Access Control"
        subtitle="Manage Hotel Rona staff accounts, role-based permissions, session revocation, and approval PIN security."
        actions={
          hasPermission('users.manage') && (
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Invite Staff User
            </button>
          )
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        <button type="button" onClick={() => setActiveTab('users')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${activeTab === 'users' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
          Staff Directory ({users.length})
        </button>
        <button type="button" onClick={() => setActiveTab('roles')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${activeTab === 'roles' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
          Roles &amp; Permissions Matrix
        </button>
        <button type="button" onClick={() => setActiveTab('security')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${activeTab === 'security' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
          My Security &amp; PIN
        </button>
      </div>

      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Staff Member</th>
                    <th className="py-2.5 px-4 font-medium">Department</th>
                    <th className="py-2.5 px-4 font-medium">Role</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{u.fullName} {u.uid === profile?.uid && <span className="text-slate-400">(You)</span>}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{u.department}</td>
                      <td className="py-2.5 px-4">
                        {hasPermission('users.manage') && u.uid !== profile?.uid ? (
                          <select
                            value={u.roleId}
                            onChange={(e) => handleUpdateUser(u.id, { roleId: Number(e.target.value) })}
                            className="rounded border border-slate-200 px-2 py-1 text-xs bg-white"
                          >
                            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select>
                        ) : (
                          <span className="font-medium text-slate-800">{u.roleName}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4"><StatusText status={u.isActive ? 'Active' : 'Disabled'} /></td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {hasPermission('users.manage') && u.uid !== profile?.uid && (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                              className={`inline-flex items-center gap-1 font-medium ${u.isActive ? 'text-rose-700' : 'text-emerald-700'}`}
                            >
                              {u.isActive ? <><UserX className="w-3.5 h-3.5" /> Disable</> : <><UserCheck className="w-3.5 h-3.5" /> Activate</>}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u.id, { revokeSessions: true })}
                              className="text-slate-600 hover:text-slate-900"
                            >
                              Revoke Sessions
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {invites.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Pending &amp; Accepted Staff Invitations</div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-4">Email</th>
                    <th className="py-2 px-4">Name</th>
                    <th className="py-2 px-4">Department</th>
                    <th className="py-2 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2 px-4 font-mono-num">{inv.email}</td>
                      <td className="py-2 px-4">{inv.fullName || '—'}</td>
                      <td className="py-2 px-4">{inv.department}</td>
                      <td className="py-2 px-4"><StatusText status={inv.accepted ? 'Accepted' : 'Pending Sign-In'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'roles' && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Module &amp; Permission</th>
                  {roles.map((r) => (
                    <th key={r.id} className="py-2.5 px-3 font-medium text-center">{r.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {permissions.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 px-4">
                      <div className="font-medium text-slate-900">{p.module} · <span className="font-mono-num text-[11px]">{p.code}</span></div>
                      <div className="text-[11px] text-slate-500">{p.description}</div>
                    </td>
                    {roles.map((r) => {
                      const checked = r.name === 'Administrator' || r.permissionIds.includes(p.id);
                      return (
                        <td key={r.id} className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={r.name === 'Administrator' || !hasPermission('users.manage')}
                            onChange={() => handleTogglePermission(r, p.id)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <form onSubmit={handleSetPin} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <KeyRound className="w-4 h-4 text-[#0B162C]" />
              <span>Supervisor Approval PIN</span>
            </div>
            <p className="text-slate-500">
              Set or reset your secondary 4–8 digit financial authorization PIN (stored using salted scrypt hashing on the server).
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">New 4–8 Digit PIN</label>
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4,8}"
                required
                placeholder="••••"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white hover:bg-slate-800">
              Save / Reset Approval PIN
            </button>
          </form>

          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Shield className="w-4 h-4 text-emerald-700" />
              <span>Authentication &amp; Session Architecture</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Hotel Rona uses Google Sign-In via Firebase Authentication with short-lived ID tokens verified on every Express API request. Tokens remain strictly in memory and are never persisted in browser storage. Password recovery and multi-factor authentication are managed through your organization&apos;s Google Account security settings.
            </p>
          </div>
        </div>
      )}

      <Modal open={showInviteModal} onClose={() => setShowInviteModal(false)} title="Invite Hotel Staff Member" maxWidth="max-w-md">
        <form onSubmit={handleInvite} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Staff Google Email</label>
            <input type="email" required placeholder="accountant@hotelrona.sa" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Full Name</label>
            <input type="text" required value={inviteForm.fullName} onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Department</label>
              <input type="text" value={inviteForm.department} onChange={(e) => setInviteForm({ ...inviteForm, department: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Assigned Role</label>
              <select value={inviteForm.roleId} onChange={(e) => setInviteForm({ ...inviteForm, roleId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setShowInviteModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Send / Save Invite</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
