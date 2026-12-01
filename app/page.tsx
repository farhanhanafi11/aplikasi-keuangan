'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { AuthScreen } from '@/components/AuthScreen';
import { AppShell } from '@/components/AppShell';

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const initializedUserRef = useRef<string | null>(null);

  // Otomatis membuat dompet & kategori awal saat pengguna baru pertama kali masuk
  const initUserData = useCallback(async (userId: string) => {
    if (initializedUserRef.current === userId) {
      setLoading(false);
      return;
    }
    initializedUserRef.current = userId;
    setLoading(true);

    try {
      const { data: existingAccounts } = await supabase
        .from('accounts')
        .select('id')
        .eq('user_id', userId)
        .limit(1);

      if (existingAccounts && existingAccounts.length === 0) {
        await supabase.from('accounts').insert([
          { user_id: userId, name: 'Dompet Tunai', type: 'cash', initial_balance: 0 },
          { user_id: userId, name: 'Rekening Bank', type: 'bank', initial_balance: 0 },
        ]);

        const { data: existingCategories } = await supabase
          .from('categories')
          .select('id')
          .eq('user_id', userId)
          .limit(1);

        if (existingCategories && existingCategories.length === 0) {
          await supabase.from('categories').insert([
            { user_id: userId, name: 'Gaji', type: 'income', icon: 'briefcase', pillar: 'needs' },
            { user_id: userId, name: 'Pemasukan Lain', type: 'income', icon: 'plus-circle', pillar: 'needs' },
            { user_id: userId, name: 'Makan & Minum', type: 'expense', icon: 'utensils', pillar: 'needs' },
            { user_id: userId, name: 'Transportasi', type: 'expense', icon: 'car', pillar: 'needs' },
            { user_id: userId, name: 'Tagihan & Utilitas', type: 'expense', icon: 'zap', pillar: 'needs' },
            { user_id: userId, name: 'Belanja Harian', type: 'expense', icon: 'shopping-bag', pillar: 'needs' },
            { user_id: userId, name: 'Kesehatan', type: 'expense', icon: 'heart', pillar: 'needs' },
          ]);
        }
      }
    } finally {
      setLoading(false);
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

  if (!user) {
    return <AuthScreen />;
  }

  return <AppShell user={user} onLogout={handleLogout} />;
}
