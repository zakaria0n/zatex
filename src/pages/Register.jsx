import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, useNavigate } from 'react-router-dom';

import logo from '../assets/logo.png';

const Register = () => {
    const [formData, setFormData] = useState({
        email: '',
        password: '',
        full_name: '',
        university: '',
        field_of_study: ''
    });

    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const { register } = useAuth();
    const navigate = useNavigate();

    const handleChange = (e) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);

        const { error: registerError } = await register(formData.email, formData.password, {
            full_name: formData.full_name,
            university: formData.university,
            field_of_study: formData.field_of_study
        });

        if (registerError) {
            setError(registerError.message);
        } else {
            navigate('/waitlist'); // Par défaut les inscrits vont en attente
        }
        setLoading(false);
    };

    return (
        <div className="app-container animate-fade-in" style={{ justifyContent: 'center', alignItems: 'center' }}>
            <div className="glass-panel" style={{ width: '100%', maxWidth: '450px', padding: '2.5rem 2rem' }}>
                <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                    <img src={logo} alt="ZKR Logo" style={{ height: '48px', marginBottom: '1rem' }} />
                    <h2 style={{ fontSize: '1.25rem', fontWeight: 'bold', fontFamily: 'Outfit, sans-serif' }}>Create Account</h2>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '0.25rem' }}>Join the waitlist for ZATEX</p>
                </div>

                {error && (
                    <div style={{ backgroundColor: 'var(--bg-surface)', borderLeft: '3px solid var(--danger)', padding: '10px', marginBottom: '1rem', borderRadius: '4px', fontSize: '0.875rem' }}>
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit}>
                    <div className="input-group">
                        <label className="input-label" htmlFor="full_name">Full Name</label>
                        <input
                            id="full_name" type="text" name="full_name" className="input-field"
                            placeholder="John Doe" value={formData.full_name} onChange={handleChange} required
                        />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                        <div className="input-group">
                            <label className="input-label" htmlFor="university">University</label>
                            <input
                                id="university" type="text" name="university" className="input-field"
                                placeholder="Ex: Sorbonne" value={formData.university} onChange={handleChange} required
                            />
                        </div>

                        <div className="input-group">
                            <label className="input-label" htmlFor="field_of_study">Field of Study</label>
                            <input
                                id="field_of_study" type="text" name="field_of_study" className="input-field"
                                placeholder="Ex: Informatique" value={formData.field_of_study} onChange={handleChange} required
                            />
                        </div>
                    </div>

                    <div className="input-group">
                        <label className="input-label" htmlFor="email">Email address</label>
                        <input
                            id="email" type="email" name="email" className="input-field"
                            placeholder="john@example.com" value={formData.email} onChange={handleChange} required
                        />
                    </div>

                    <div className="input-group" style={{ marginBottom: '2rem' }}>
                        <label className="input-label" htmlFor="password">Password</label>
                        <input
                            id="password" type="password" name="password" className="input-field"
                            placeholder="••••••••" value={formData.password} onChange={handleChange} required minLength="6"
                        />
                    </div>

                    <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '0.75rem' }} disabled={loading}>
                        {loading ? <div className="loader" style={{ width: '18px', height: '18px', borderWidth: '2px' }}></div> : 'Créer un compte'}
                    </button>
                </form>

                <p style={{ textAlign: 'center', marginTop: '1.5rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                    Already have an account? <Link to="/login" style={{ color: 'var(--text-accent)', textDecoration: 'none' }}>Log in</Link>
                </p>
            </div>
        </div>
    );
};

export default Register;
