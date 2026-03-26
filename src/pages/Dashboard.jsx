import React, { useState, useEffect, useRef } from 'react';
import Editor from '@monaco-editor/react';
import { Send, Download, FileText, Play, Bot, User, RefreshCw, Paperclip } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import axios from 'axios';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';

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
    const [compileError, setCompileError] = useState(null); // null or error string

    // Templates State
    const [templates, setTemplates] = useState([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState('');

    // Chat State
    const [messages, setMessages] = useState([
        { role: 'assistant', content: "Bonjour ! Je suis l'assistant ZATEX. Que souhaitez-vous générer en LaTeX aujourd'hui ?" }
    ]);
    const [currentPrompt, setCurrentPrompt] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const messagesEndRef = useRef(null);
    const [selectedFile, setSelectedFile] = useState(null);
    const [compileTimeout, setCompileTimeout] = useState(null);

    // Charger les templates
    useEffect(() => {
        const fetchTemplates = async () => {
            try {
                const { data } = await axios.get(`${API_URL}/api/templates`, {
                    headers: { Authorization: `Bearer ${session.access_token}` }
                });
                if (data.templates) {
                    setTemplates(data.templates);
                }
            } catch (err) {
                console.error("Erreur chargement templates", err);
            }
        };
        fetchTemplates();
    }, [session.access_token]);

    // Auto-compilation (Debounce 2000ms)
    useEffect(() => {
        if (!latexCode || isCompiling) return;
        if (compileTimeout) clearTimeout(compileTimeout);
        const timeoutId = setTimeout(() => {
            compileLatex();
        }, 2000);
        setCompileTimeout(timeoutId);
        return () => clearTimeout(timeoutId);
    }, [latexCode]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const compileLatex = async () => {
        setIsCompiling(true);
        setCompileError(null);
        try {
            const { data } = await axios.post(
                `${API_URL}/api/latex/compile`,
                { latexContent: latexCode, title: 'Document', templateId: selectedTemplateId || null },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );

            if (data.document?.pdf_url) {
                setPdfUrl(data.document.pdf_url);
            }
        } catch (error) {
            console.error("Compilation error", error);
            const errMsg = error.response?.data?.error || error.message || 'Erreur de compilation inconnue';
            setCompileError(errMsg);
        } finally {
            setIsCompiling(false);
        }
    };

    const downloadPdf = () => {
        if (pdfUrl) {
            window.open(pdfUrl, '_blank');
        }
    };

    const extractTextFromPdf = async (file) => {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let text = '';
        const maxPages = Math.min(pdf.numPages, 30);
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

        let displayMessage = userMessage;
        if (fileName) {
            displayMessage += displayMessage ? `\n[Fichier joint: ${fileName}]` : `[Fichier joint: ${fileName}]`;
        }

        setMessages(prev => [...prev, { role: 'user', content: displayMessage }]);
        setCurrentPrompt('');
        setIsGenerating(true);

        try {
            let fileExtractedText = '';
            if (selectedFile) {
                if (selectedFile.type === 'application/pdf' || selectedFile.name.toLowerCase().endsWith('.pdf')) {
                    fileExtractedText = await extractTextFromPdf(selectedFile);
                } else {
                    fileExtractedText = await selectedFile.text();
                }

                if (fileExtractedText.length > 15000) {
                    fileExtractedText = fileExtractedText.substring(0, 15000) + '\n\n...(Texte tronqué)';
                }
            }

            const basePrompt = userMessage || (selectedFile ? "Voici un fichier. Peux-tu l'analyser ou le formater en LaTeX ?" : "");
            const finalPrompt = selectedFile ? `${basePrompt}\n\nVoici le contenu du fichier:\n${fileExtractedText}` : basePrompt;

            const selectedTemplateObj = templates.find(t => t.id === selectedTemplateId);
            const templateContent = selectedTemplateObj ? selectedTemplateObj.latex_content : '';

            setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

            const response = await fetch(`${API_URL}/api/chat`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${session.access_token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    prompt: finalPrompt,
                    history: messages.map(m => ({ role: m.role, content: m.content })),
                    currentLatex: latexCode,
                    templateContent: templateContent
                })
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error || 'Erreur réseau');
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let assistantFullResponse = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n');

                for (const line of lines) {
                    if (line.trim() === 'data: [DONE]') break;
                    if (line.startsWith('data: ')) {
                        try {
                            const data = JSON.parse(line.replace(/^data: /, ''));
                            if (data.error) throw new Error(data.error);
                            if (data.content) {
                                assistantFullResponse += data.content;

                                setMessages(prev => {
                                    const newMessages = [...prev];
                                    newMessages[newMessages.length - 1].content =
                                        assistantFullResponse.replace(/```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g, '\n*[Génération du code LaTeX en cours...]*\n').trim();
                                    return newMessages;
                                });

                                const match = assistantFullResponse.match(/```(?:latex|tex)?\s*([\s\S]*?)(?:```|$)/);
                                if (match && match[1]) {
                                    setLatexCode(match[1].trim());
                                }
                            }
                        } catch (e) { }
                    }
                }
            }

            setMessages(prev => {
                const newMessages = [...prev];
                newMessages[newMessages.length - 1].content =
                    assistantFullResponse.replace(/```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g, '\n*[Code LaTeX mis à jour]*\n').trim();
                return newMessages;
            });

            setSelectedFile(null);
        } catch (error) {
            console.error("Erreur Chat API", error);
            const errorMsg = error.message || "Désolé, une erreur s'est produite avec l'IA.";
            setMessages(prev => {
                const newMsgs = [...prev];
                if (newMsgs[newMsgs.length - 1].role === 'assistant') {
                    newMsgs[newMsgs.length - 1].content = errorMsg;
                } else {
                    newMsgs.push({ role: 'assistant', content: errorMsg });
                }
                return newMsgs;
            });
            alert(errorMsg);
        } finally {
            setIsGenerating(false);
        }
    };

    return (
        <div className="dashboard-wrapper">
            {/* Colonne Chat IA (Gauche) */}
            <div className="chat-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ fontSize: '0.9rem', fontWeight: '500', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Bot size={16} color="var(--text-secondary)" />
                        Assistant ZATEX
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
                            placeholder="Générer un document..."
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
            <div className="editor-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
                        <h3 style={{ fontSize: '1rem', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FileText size={18} color="var(--text-secondary)" /> Source (.tex)
                        </h3>
                        {/* Sélecteur de Templates */}
                        <select
                            className="input-field"
                            style={{ padding: '4px 8px', fontSize: '0.8rem', width: 'auto', marginBottom: 0 }}
                            value={selectedTemplateId}
                            onChange={(e) => setSelectedTemplateId(e.target.value)}
                        >
                            <option value="">Aucun template (Classique)</option>
                            {templates.map(t => (
                                <option key={t.id} value={t.id}>{t.name}</option>
                            ))}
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
            <div className="preview-panel">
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
                    ) : compileError ? (
                        <div style={{ width: '100%', height: '100%', overflow: 'auto', padding: '1rem', boxSizing: 'border-box' }}>
                            <div style={{
                                backgroundColor: '#1a0000',
                                border: '1px solid #7f1d1d',
                                borderRadius: '8px',
                                padding: '1rem',
                                color: '#fca5a5',
                                fontFamily: '"Fira Mono", "Courier New", monospace',
                                fontSize: '0.78rem',
                                lineHeight: '1.6',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem', borderBottom: '1px solid #7f1d1d', paddingBottom: '0.5rem' }}>
                                    <span style={{ fontSize: '1rem' }}>🔴</span>
                                    <span style={{ color: '#f87171', fontWeight: '600', fontSize: '0.85rem', fontFamily: 'inherit' }}>Erreur de compilation pdfLaTeX</span>
                                </div>
                                {compileError.split('\n').map((line, i) => {
                                    const isErrorLine = line.startsWith('!');
                                    const isLinNum = line.startsWith('l.');
                                    return (
                                        <div key={i} style={{
                                            color: isErrorLine ? '#f87171' : isLinNum ? '#fbbf24' : '#fca5a5',
                                            fontWeight: isErrorLine ? '700' : 'normal',
                                            paddingLeft: isLinNum ? '1rem' : '0'
                                        }}>
                                            {line || '\u00A0'}
                                        </div>
                                    );
                                })}
                                <div style={{ marginTop: '1rem', borderTop: '1px solid #7f1d1d', paddingTop: '0.75rem', color: '#9ca3af', fontSize: '0.75rem' }}>
                                    💡 Corrigez les lignes en rouge dans l'éditeur et recompilez.
                                </div>
                            </div>
                        </div>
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
