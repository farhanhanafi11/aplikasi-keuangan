'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { migrateLegacyUserStorage } from '@/lib/userStorage';
import { AuthScreen } from '@/components/AuthScreen';
import { AppShell } from '@/components/AppShell';

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const initializedUserRef = useRef<string | null>(null);
  const initializingUserRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const [initializationError, setInitializationError] = useState<string | null>(null);

  const initUserData = useCallback(async (userId: string) => {
    if (initializedUserRef.current === userId) {
      setLoading(false);
      return;
    }
    if (initializingUserRef.current?.userId === userId) {
      try {
        await initializingUserRef.current.promise;
      } catch (error: unknown) {
        setInitializationError((current) =>
          current ??
          (error instanceof Error ? error.message : 'Gagal menyiapkan data pengguna.')
        );
      }
      return;
    }

    setLoading(true);
    setInitializationError(null);
    try {
      migrateLegacyUserStorage(userId);
    } catch (error: unknown) {
      setInitializationError(
        error instanceof Error ? error.message : 'Gagal memigrasikan pengaturan lokal.'
      );
      setLoading(false);
      return;
    }
    const initialization = (async () => {
      const { data: existingAccounts, error: accountsError } = await supabase
        .from('accounts')
        .select('id')
        .eq('user_id', userId)
        .limit(1);

      if (accountsError) throw accountsError;
      if (!existingAccounts) throw new Error('Gagal memeriksa dompet pengguna.');

      if (existingAccounts.length === 0) {
        const { error } = await supabase.from('accounts').insert([
          {
            user_id: userId,
            name: 'Dompet Tunai',
            type: 'cash',
            balance: 0,
            initial_balance: 0,
            include_in_budget: true,
          },
          {
            user_id: userId,
            name: 'Rekening Bank',
            type: 'bank',
            balance: 0,
            initial_balance: 0,
            include_in_budget: true,
          },
        ]);
        if (error) throw error;
      }

      const { data: existingCategories, error: categoriesError } = await supabase
        .from('categories')
        .select('id')
        .eq('user_id', userId);

      if (categoriesError) throw categoriesError;
      if (!existingCategories) throw new Error('Gagal memeriksa kategori pengguna.');

      if (existingCategories.length === 0) {
        const { error } = await supabase.from('categories').insert([
          { user_id: userId, name: 'Makan & Minum', type: 'expense', icon: 'utensils', pillar: 'needs' },
          { user_id: userId, name: 'Transportasi', type: 'expense', icon: 'car', pillar: 'needs' },
          { user_id: userId, name: 'Tagihan & Utilitas', type: 'expense', icon: 'zap', pillar: 'needs' },
          { user_id: userId, name: 'Hiburan & Jajan', type: 'expense', icon: 'film', pillar: 'wants' },
          { user_id: userId, name: 'Belanja', type: 'expense', icon: 'shopping-bag', pillar: 'wants' },
          { user_id: userId, name: 'Gaji & Pemasukan', type: 'income', icon: 'briefcase', pillar: 'needs' },
        ]);
        if (error) throw error;
      }
    })();

    initializingUserRef.current = { userId, promise: initialization };
    try {
      await initialization;
      if (initializingUserRef.current?.userId === userId) {
        initializedUserRef.current = userId;
      }
    } catch (error: unknown) {
      if (initializingUserRef.current?.userId === userId) {
        setInitializationError(
          error instanceof Error ? error.message : 'Gagal menyiapkan data pengguna.'
        );
      }
    } finally {
      if (initializingUserRef.current?.userId === userId) {
        initializingUserRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        initUserData(session.user.id);
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        initUserData(session.user.id);
      } else {
        initializedUserRef.current = null;
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [initUserData]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    initializedUserRef.current = null;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (initializationError && user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-900 px-6 text-center">
        <p role="alert" className="text-sm text-red-300">
          Gagal menyiapkan data akun: {initializationError}
        </p>
        <button
          type="button"
          onClick={() => initUserData(user.id)}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
        >
          Coba lagi
        </button>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return <AppShell key={user.id} user={user} onLogout={handleLogout} />;
}
