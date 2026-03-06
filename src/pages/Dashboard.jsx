import React, { useState, useEffect, useRef } from 'react';
import Editor from '@monaco-editor/react';
import { Send, Download, FileText, Play, Bot, User, RefreshCw, Paperclip } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import axios from 'axios';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';
import logo from '../assets/logo.png';

// Configurer le worker PDF.js avec le fichier local (vite bundle)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const Dashboard = () => {
    const { session, userProfile } = useAuth();

    const [latexCode, setLatexCode] = useState(`\\documentclass{article}
\\usepackage[utf8]{inputenc}
\\title{Bienvenue sur ZATEX}
\\author{${userProfile?.full_name || 'Utilisateur'}}
\\date{\\today}

\\begin{document}
\\maketitle
\\section{Introduction}
Ceci est votre code Latex initialisé automatiquement. Demandez à l'IA de le modifier ou de créer une structure personnalisée.
\\end{document}
`);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [isCompiling, setIsCompiling] = useState(false);
    const [theme, setTheme] = useState('normal');

    // Chat State
    const [messages, setMessages] = useState([
        { role: 'assistant', content: "Bonjour ! Je suis l'assistant ZATEX. Que souhaitez-vous générer en LaTeX aujourd'hui ?" }
    ]);
    const [currentPrompt, setCurrentPrompt] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const messagesEndRef = useRef(null);
    const [selectedFile, setSelectedFile] = useState(null);

    // Scroll to bottom of chat
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const compileLatex = async () => {
        setIsCompiling(true);
        try {
            const { data } = await axios.post(
                `${API_URL}/api/latex/compile`,
                { latexContent: latexCode, title: 'Document', theme },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );

            if (data.document?.pdf_url) {
                setPdfUrl(data.document.pdf_url);
            }
        } catch (error) {
            console.error("Compilation error", error);
            alert("Erreur lors de la compilation LaTeX.");
        } finally {
            setIsCompiling(false);
        }
    };

    const downloadPdf = () => {
        if (pdfUrl) {
            window.open(pdfUrl, '_blank');
        }
    };

    // Fonction utilitaire pour extraire le texte d'un PDF côté client
    const extractTextFromPdf = async (file) => {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let text = '';
        const maxPages = Math.min(pdf.numPages, 30); // Limite à 30 pages pour éviter de freeze le navigateur
        for (let i = 1; i <= maxPages; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const strings = content.items.map(item => item.str);
            text += strings.join(' ') + '\n';
        }
        return text;
    };

    const handleSendMessage = async (e) => {
        e.preventDefault();
        if ((!currentPrompt.trim() && !selectedFile) || isGenerating) return;

        const userMessage = currentPrompt.trim();
        const fileName = selectedFile ? selectedFile.name : null;

        // Add User Message to UI
        let displayMessage = userMessage;
        if (fileName) {
            displayMessage += displayMessage ? `\n[Fichier joint: ${fileName}]` : `[Fichier joint: ${fileName}]`;
        }

        setMessages(prev => [...prev, { role: 'user', content: displayMessage || `[Fichier joint: ${fileName}]` }]);
        setCurrentPrompt('');
        setIsGenerating(true);

        try {
            let fileExtractedText = '';

            // Extraction locale du texte si c'est un PDF ou un TXT
            if (selectedFile) {
                if (selectedFile.type === 'application/pdf' || selectedFile.name.toLowerCase().endsWith('.pdf')) {
                    fileExtractedText = await extractTextFromPdf(selectedFile);
                } else {
                    fileExtractedText = await selectedFile.text(); // natif JS pour les Txt, Md etc..
                }

                // Tronquer le texte si trop long (15000 chars)
                if (fileExtractedText.length > 15000) {
                    fileExtractedText = fileExtractedText.substring(0, 15000) + '\n\n...(Texte tronqué)';
                }
            }

            const basePrompt = userMessage || (selectedFile ? "Voici un fichier. Peux-tu l'analyser ou le formater en LaTeX ?" : "");
            const finalPrompt = selectedFile ? `${basePrompt}\n\nVoici le contenu du fichier:\n${fileExtractedText}` : basePrompt;

            // On envoie un simple JSON vu qu'on a déjà le texte en string ! Plus besoin de formData/multer
            const { data } = await axios.post(
                `${API_URL}/api/chat`,
                {
                    prompt: finalPrompt,
                    history: messages.map(m => ({ role: m.role, content: m.content }))
                },
                {
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                        'Content-Type': 'application/json'
                    }
                }
            );

            const resultContent = data.content;

            // 1. On affiche la réponse complète (ou nettoyée) dans le chat
            const displayResponse = resultContent.replace(/```(?:latex|tex)?\s*[\s\S]*?```/g, '\n*[Code LaTeX mis à jour dans l\'éditeur]*\n').trim();
            setMessages(prev => [...prev, { role: 'assistant', content: displayResponse || "J'ai mis à jour votre code LaTeX !" }]);

            // 2. On extrait le code LaTeX pour l'éditeur
            const match = resultContent.match(/```(?:latex|tex)?\s*([\s\S]*?)```/);
            if (match) {
                setLatexCode(match[1].trim());
            }

            setSelectedFile(null); // Clear file
        } catch (error) {
            console.error("Erreur Chat API", error);

            // On essaie de récupérer le message d'erreur exact du backend s'il existe
            let errorMsg = "Désolé, une erreur s'est produite avec l'IA.";
            if (error.response && error.response.data && error.response.data.error) {
                errorMsg = `Erreur : ${error.response.data.error}`;
            }

            setMessages(prev => [...prev, { role: 'assistant', content: errorMsg }]);
            alert(errorMsg);
        } finally {
            setIsGenerating(false);
        }
    };

    return (
        <div style={{ display: 'flex', height: '100%', width: '100%', overflow: 'hidden' }}>

            {/* Colonne Chat IA (Gauche) */}
            <div style={{
                width: '350px',
                display: 'flex',
                flexDirection: 'column',
                borderRight: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-surface)'
            }}>
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ fontSize: '0.9rem', fontWeight: '500', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Bot size={16} color="var(--text-secondary)" />
                        Assistant d'Édition
                    </h3>
                    <button
                        className="btn btn-secondary"
                        style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                        title="Nouveau Document"
                        onClick={() => {
                            setMessages([{ role: 'assistant', content: "Nouveau document. Que souhaitez-vous générer ?" }]);
                            setLatexCode(`\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\begin{document}\n\n\\end{document}`);
                            setPdfUrl(null);
                        }}
                    >
                        <FileText size={14} /> Nouveau
                    </button>
                </div>

                {/* Messages */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {messages.map((msg, index) => (
                        <div key={index} style={{
                            display: 'flex',
                            flexDirection: msg.role === 'user' ? 'row-reverse' : 'row',
                            gap: '10px'
                        }}>
                            <div style={{
                                width: '28px', height: '28px', borderRadius: '4px', flexShrink: 0,
                                backgroundColor: msg.role === 'user' ? 'var(--bg-panel)' : 'var(--bg-dark)',
                                border: '1px solid var(--border-color)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                                {msg.role === 'user' ? <User size={14} color="var(--text-secondary)" /> : <Bot size={14} color="var(--text-primary)" />}
                            </div>
                            <div className={`chat-bubble ${msg.role === 'assistant' ? 'bubble-ai' : 'bubble-user'}`}>
                                {msg.content}
                            </div>
                        </div>
                    ))}
                    <div ref={messagesEndRef} />
                </div>

                {/* Formulaire message */}
                <div style={{ padding: '1rem', borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-surface)' }}>
                    {selectedFile && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--success)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <Paperclip size={12} /> {selectedFile.name}
                            <button onClick={() => setSelectedFile(null)} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', marginLeft: 'auto' }}>✕</button>
                        </div>
                    )}
                    <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '8px' }}>
                        <label style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            width: '40px', backgroundColor: 'var(--bg-base)', border: '1px solid var(--border-color)',
                            borderRadius: '6px', cursor: 'pointer', color: 'var(--text-secondary)', transition: '0.2s'
                        }}>
                            <Paperclip size={18} />
                            <input type="file" accept=".pdf,.txt,.md,image/*" style={{ display: 'none' }} onChange={e => setSelectedFile(e.target.files[0])} />
                        </label>
                        <input
                            type="text"
                            className="input-field"
                            placeholder="Générer un tableau..."
                            value={currentPrompt}
                            onChange={(e) => setCurrentPrompt(e.target.value)}
                            style={{ flex: 1, marginBottom: 0 }}
                        />
                        <button type="submit" className="btn btn-primary" style={{ padding: '0 12px' }} disabled={isGenerating}>
                            {isGenerating ? <div className="loader" style={{ width: '16px', height: '16px' }}></div> : <Send size={18} />}
                        </button>
                    </form>
                </div>
            </div>

            {/* Colonne Centrale : Éditeur LaTeX */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid var(--border-color)', backgroundColor: 'var(--bg-dark)' }}>
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
                        <h3 style={{ fontSize: '1rem', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FileText size={18} color="var(--text-secondary)" /> Source (.tex)
                        </h3>
                        <select
                            className="input-field"
                            style={{ padding: '4px 8px', fontSize: '0.8rem', width: 'auto', marginBottom: 0 }}
                            value={theme}
                            onChange={(e) => setTheme(e.target.value)}
                        >
                            <option value="normal">Thème Classique</option>
                            <option value="universitaire">Thème Universitaire (Auto-Cover)</option>
                        </select>
                    </div>
                    <button onClick={compileLatex} className="btn btn-primary" disabled={isCompiling}>
                        {isCompiling ? <RefreshCw size={16} className="loader" style={{ border: 'none' }} /> : <Play size={16} />}
                        <span>Compiler</span>
                    </button>
                </div>
                <div style={{ flex: 1 }}>
                    <Editor
                        height="100%"
                        defaultLanguage="latex"
                        theme="vs-dark"
                        value={latexCode}
                        onChange={(val) => setLatexCode(val)}
                        options={{
                            minimap: { enabled: false },
                            fontSize: 14,
                            wordWrap: 'on',
                            padding: { top: 16 }
                        }}
                    />
                </div>
            </div>

            {/* Colonne Droite : Prévisualisation PDF */}
            <div style={{ width: '40%', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <h3 style={{ fontSize: '1rem', fontWeight: '500', color: 'var(--text-primary)' }}>Prévisualisation</h3>
                    {pdfUrl && (
                        <button onClick={downloadPdf} className="btn btn-secondary" style={{ padding: '0.25rem 0.75rem' }}>
                            <Download size={16} /> Télécharger
                        </button>
                    )}
                </div>
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {isCompiling ? (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', color: '#4b5563' }}>
                            <RefreshCw size={32} className="loader" style={{ borderColor: '#3b82f6', borderTopColor: 'transparent', border: 'none' }} />
                            <p>Compilation en cours (pdfLaTeX)...</p>
                        </div>
                    ) : pdfUrl ? (
                        <iframe
                            src={`${pdfUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                            width="100%"
                            height="100%"
                            style={{ border: 'none' }}
                            title="PDF Preview"
                        />
                    ) : (
                        <div style={{ color: '#4b5563', textAlign: 'center' }}>
                            <FileText size={48} style={{ opacity: 0.5, margin: '0 auto 1rem' }} />
                            <p>Cliquez sur "Compiler" pour générer le PDF.</p>
                        </div>
                    )}
                </div>
            </div>

        </div>
    );
};

export default Dashboard;
