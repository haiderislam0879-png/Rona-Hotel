import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { apiFetch } from '../lib/apiClient.ts';

export interface AppUserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  department: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

export interface HotelSettingsData {
  id: number;
  hotelName: string;
  city: string;
  country: string;
  currency: string;
  timezone: string;
  fiscalYearStartMonth: number;
  defaultVatRate: string;
  vatRegistrationNumber: string;
  ntmpLicenseNumber: string;
  languagePreference: string;
  rtlReady: boolean;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: AppUserProfile | null;
  settings: HotelSettingsData | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (code: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AppUserProfile | null>(null);
  const [settings, setSettings] = useState<HotelSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadBackendProfile = useCallback(async () => {
    try {
      setAuthError(null);
      const data = await apiFetch<{ user: AppUserProfile; settings: HotelSettingsData | null }>('/api/me');
      setProfile(data.user);
      setSettings(data.settings);
    } catch (err: any) {
      console.error('Failed to sync profile:', err);
      setAuthError(err.message || 'Unable to verify hotel staff permissions.');
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setLoading(true);
        await loadBackendProfile();
      } else {
        setProfile(null);
        setSettings(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [loadBackendProfile]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      if (result.user) {
        setFirebaseUser(result.user);
        setLoading(true);
        await loadBackendProfile();
        setLoading(false);
      }
    } catch (err: any) {
      setLoading(false);
      if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(err?.message || 'Google Sign-In failed.');
      }
    }
  };

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    await loadBackendProfile();
    setLoading(false);
  }, [loadBackendProfile]);

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
    setSettings(null);
    setAuthError(null);
  };

  const hasPermission = useCallback(
    (code: string) => {
      if (!profile) return false;
      if (profile.roleName === 'Administrator') return true;
      return profile.permissions.includes(code);
    },
    [profile],
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        settings,
        loading,
        authError,
        signInWithGoogle,
        logout,
        refreshProfile,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
