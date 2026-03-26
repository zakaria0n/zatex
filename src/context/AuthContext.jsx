import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { AuthContext } from './auth-context';

export const AuthProvider = ({ children }) => {
    const [session, setSession] = useState(null);
    const [userProfile, setUserProfile] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
            setSession(currentSession);

            if (currentSession?.user) {
                fetchUserProfile(currentSession.user.id);
            } else {
                setLoading(false);
            }
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, currentSession) => {
            setSession(currentSession);

            if (currentSession?.user) {
                fetchUserProfile(currentSession.user.id);
            } else {
                setUserProfile(null);
                setLoading(false);
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    const fetchUserProfile = async (userId) => {
        try {
            const { data, error } = await supabase
                .from('users')
                .select('*')
                .eq('id', userId)
                .single();

            if (error) {
                console.error('Error fetching user profile:', error);
            } else {
                setUserProfile(data);
            }
        } catch (error) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const login = async (email, password) => {
        return supabase.auth.signInWithPassword({ email, password });
    };

    const register = async (email, password, userData) => {
        const { data, error } = await supabase.auth.signUp({
            email,
            password
        });

        if (error) {
            return { error };
        }

        if (data?.user) {
            const { error: updateError } = await supabase
                .from('users')
                .update({
                    full_name: userData.full_name,
                    university: userData.university,
                    field_of_study: userData.field_of_study
                })
                .eq('id', data.user.id);

            if (updateError) {
                console.error('Error updating additional profile info:', updateError);
            }
        }

        return { data, error: null };
    };

    const logout = async () => {
        return supabase.auth.signOut();
    };

    return (
        <AuthContext.Provider value={{ session, userProfile, loading, login, register, logout, fetchUserProfile }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};
