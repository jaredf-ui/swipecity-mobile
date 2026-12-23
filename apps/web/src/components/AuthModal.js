import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { X, Mail, Lock, User, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContextNative';

const googleSignInAvailable = false;
const AuthModal = ({ isOpen, onClose, onShowTerms, onShowPrivacy }) => {
  const { signIn, signUp, signInWithGoogle, resetPassword, error: authError } = useAuth();
  const [mode, setMode] = useState('signup'); // Start with signup for new users
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    displayName: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [webViewport, setWebViewport] = useState(null);


  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Keep keyboard focus within the active dialog and restore the opener on close.
  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialog.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter((node) => !node.hidden && node.getAttribute('aria-hidden') !== 'true');
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [isOpen]);

  // Mobile browser keyboards can shrink the visual viewport without resizing the layout viewport.
  useEffect(() => {
    if (!isOpen || Capacitor.getPlatform() !== 'web' || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const updateViewport = () => setWebViewport({
      top: viewport.offsetTop,
      left: viewport.offsetLeft,
      width: viewport.width,
      height: viewport.height,
    });
    updateViewport();
    viewport.addEventListener('resize', updateViewport);
    viewport.addEventListener('scroll', updateViewport);
    return () => {
      viewport.removeEventListener('resize', updateViewport);
      viewport.removeEventListener('scroll', updateViewport);
    };
  }, [isOpen]);

  // Keep the native WebView from shifting the fixed modal under the status bar.
  useEffect(() => {
    if (!isOpen || Capacitor.getPlatform() !== 'ios') return;
    Keyboard.setScroll({ isDisabled: true }).catch(console.warn);
    return () => {
      Keyboard.setScroll({ isDisabled: false }).catch(console.warn);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    setError('');
  };

  const validateForm = () => {
    
    if (!formData.email || !formData.email.includes('@')) {
      setError('Please enter a valid email address');
      return false;
    }

    if (mode === 'signup') {
      if (!formData.displayName || formData.displayName.trim().length < 2) {
        setError('Please enter your name (at least 2 characters)');
        return false;
      }
      if (!formData.password || formData.password.length < 6) {
        setError('Password must be at least 6 characters long');
        return false;
      }
      if (formData.password !== formData.confirmPassword) {
        setError('Passwords do not match');
        return false;
      }
      if (!agreedToTerms) {
        setError('Please agree to the Terms of Service and Privacy Policy');
        return false;
      }
    }

    if (mode === 'signin' && (!formData.password || formData.password.length < 6)) {
      setError('Please enter your password (at least 6 characters)');
      return false;
    }

    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!validateForm()) {
      return;
    }
    
    setLoading(true);
    setError('');
    setSuccess('');

    // Add timeout to prevent infinite hanging
    const timeout = setTimeout(() => {
      setLoading(false);
      setError('Operation timed out. Please check your connection and try again.');
    }, 30000); // 30 second timeout

    try {
      let result;
      
      if (mode === 'signin') {
        result = await signIn(formData.email, formData.password);
        
        // DEBUG: Signal successful auth to main app
        if (result && result.uid) {
          window.authModalUser = result;
        }
      } else if (mode === 'signup') {
        
        try {
          result = await signUp(formData.email, formData.password, formData.displayName);
        } catch (signUpError) {
          throw signUpError; // Re-throw to be caught by outer catch
        }
        
      } else if (mode === 'forgot') {
        result = await resetPassword(formData.email);
        if (result.success) {
          setSuccess('Password reset email sent! Check your inbox AND spam folder. If found in spam, mark as "Not Spam" to ensure future delivery.');
          setTimeout(() => {
            setMode('signin');
            setSuccess('');
          }, 5000); // Give more time to read the message
        }
      }

      clearTimeout(timeout);

      if (result && !result.success) {
        setError(result.error);
      } else if (result && result.success && mode !== 'forgot') {
        // Clear form data
        setFormData({
          email: '',
          password: '',
          confirmPassword: '',
          displayName: ''
        });
        // Successfully authenticated, close modal
        onClose();
      }
    } catch (err) {
      clearTimeout(timeout);
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    
    // Add a timeout to prevent hanging
    const timeout = setTimeout(() => {
      setLoading(false);
      setError('Google sign-in timed out. Please try again or use email/password.');
    }, 15000); // 15 second timeout
    
    try {
      const result = await signInWithGoogle();
      clearTimeout(timeout);
      
      if (result && result.success) {
        onClose();
      } else {
        setError(result?.error || 'Google sign-in failed. Please try again.');
      }
    } catch (err) {
      clearTimeout(timeout);
      setError('Google sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: webViewport ? webViewport.top : 0,
      left: webViewport ? webViewport.left : 0,
      right: webViewport ? 'auto' : 0,
      bottom: webViewport ? 'auto' : 0,
      width: webViewport ? webViewport.width : undefined,
      height: webViewport ? webViewport.height : undefined,
      boxSizing: 'border-box',
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 10000,
      padding: '20px',
    }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" tabIndex={-1} style={{
        backgroundColor: 'white',
        borderRadius: '20px',
        width: '100%',
        maxWidth: '440px',
        maxHeight: '100%',
        overflow: 'auto',
        position: 'relative',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)'
      }}>
        {/* Header */}
        <div style={{
          padding: '24px',
          borderBottom: '1px solid #f0f0f0',
          position: 'sticky',
          top: 0,
          zIndex: 1,
          backgroundColor: 'white'
        }}>
          <button
          ref={closeRef}
          type="button"
          aria-label="Close"
            onClick={onClose}
            style={{
              position: 'absolute',
              right: '24px',
              top: '24px',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <X size={24} color="#4A4A4A" />
          </button>
          
          <h2 id="auth-modal-title" style={{
            fontSize: '24px',
            fontWeight: 'bold',
            margin: 0,
            color: '#111111'
          }}>
            {mode === 'signin' ? 'Welcome Back' : mode === 'signup' ? 'Create Account' : 'Reset Password'}
          </h2>
          <p style={{
            fontSize: '14px',
            color: '#4A4A4A',
            marginTop: '8px'
          }}>
            {mode === 'signin' 
              ? 'Sign in to continue to SwipeCity' 
              : mode === 'signup' 
              ? 'Join SwipeCity marketplace today' 
              : 'Enter your email to reset your password'}
          </p>
        </div>

        {/* Body */}
        <div style={{ padding: '24px' }}>
          {/* Error Message */}
          {(error || authError) && (
            <div style={{
              background: '#fee',
              color: '#c00',
              padding: '12px',
              borderRadius: '8px',
              marginBottom: '16px',
              fontSize: '14px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <AlertCircle size={16} />
              {error || authError}
            </div>
          )}

          {/* Success Message */}
          {success && (
            <div style={{
              background: '#e6ffe6',
              color: '#008800',
              padding: '12px',
              borderRadius: '8px',
              marginBottom: '16px',
              fontSize: '14px'
            }}>
              {success}
            </div>
          )}

        {/* Google sign-in is hidden until the provider is implemented and tested. */}
          {googleSignInAvailable && mode !== 'forgot' && !window.Capacitor?.isNativePlatform?.() && (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px',
                  borderRadius: '12px',
                  border: '1px solid #dadce0',
                  background: 'white',
                  color: '#3c4043',
                  fontSize: '16px',
                  fontWeight: '500',
                  cursor: loading ? 'default' : 'pointer',
                  marginBottom: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  transition: 'all 0.2s',
                  boxShadow: loading ? 'none' : '0 2px 4px rgba(0,0,0,0.1)',
                  opacity: loading ? 0.6 : 1
                }}
                onMouseOver={(e) => {
                  if (!loading) {
                    e.target.style.backgroundColor = '#F4F4F2';
                    e.target.style.boxShadow = '0 4px 8px rgba(0,0,0,0.15)';
                  }
                }}
                onMouseOut={(e) => {
                  if (!loading) {
                    e.target.style.backgroundColor = 'white';
                    e.target.style.boxShadow = '0 2px 4px rgba(0,0,0,0.1)';
                  }
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                {loading ? 'Signing in...' : `Continue with Google`}
              </button>

              {/* Divider */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                margin: '0 0 24px 0',
                color: '#4A4A4A',
                fontSize: '14px'
              }}>
                <div style={{
                  flex: 1,
                  height: '1px',
                  backgroundColor: '#e0e0e0'
                }}></div>
                <span style={{
                  padding: '0 16px',
                  backgroundColor: 'white'
                }}>
                  or continue with email
                </span>
                <div style={{
                  flex: 1,
                  height: '1px',
                  backgroundColor: '#e0e0e0'
                }}></div>
              </div>
            </>
          )}

          <form onSubmit={handleSubmit}>
            {/* Name Field (Sign Up only) */}
            {mode === 'signup' && (
              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="sc-auth-name" style={{
                  display: 'block',
                  fontSize: '14px',
                  fontWeight: '500',
                  marginBottom: '8px',
                  color: '#111111'
                }}>
                  Full Name
                </label>
                <div style={{
                  position: 'relative'
                }}>
                  <User size={18} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#6B6B6B'
                  }} />
                  <input id="sc-auth-name"
                    type="text"
                    name="displayName"
                    value={formData.displayName}
                    onChange={handleInputChange}
                    placeholder="John Doe"
                    required
                    style={{
                      width: '100%',
                      padding: '12px 12px 12px 40px',
                      borderRadius: '12px',
                      border: '2px solid #111111',
                      fontSize: '16px',
                      outline: 'none',
                      transition: 'border-color 0.2s',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>
              </div>
            )}

            {/* Email Field */}
            <div style={{ marginBottom: '16px' }}>
              <label htmlFor="sc-auth-email" style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: '500',
                marginBottom: '8px',
                color: '#111111'
              }}>
                Email Address
              </label>
              <div style={{
                position: 'relative'
              }}>
                <Mail size={18} style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#6B6B6B'
                }} />
                <input id="sc-auth-email"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="you@example.com"
                  required
                  style={{
                    width: '100%',
                    padding: '12px 12px 12px 40px',
                    borderRadius: '12px',
                    border: '2px solid #111111',
                    fontSize: '16px',
                    outline: 'none',
                    transition: 'border-color 0.2s',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
            </div>

            {/* Password Field */}
            {mode !== 'forgot' && (
              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="sc-auth-password" style={{
                  display: 'block',
                  fontSize: '14px',
                  fontWeight: '500',
                  marginBottom: '8px',
                  color: '#111111'
                }}>
                  Password
                </label>
                <div style={{
                  position: 'relative'
                }}>
                  <Lock size={18} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#6B6B6B'
                  }} />
                  <input id="sc-auth-password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={formData.password}
                    onChange={handleInputChange}
                    placeholder="••••••••"
                    required
                    style={{
                      width: '100%',
                      padding: '12px 40px',
                      borderRadius: '12px',
                      border: '2px solid #111111',
                      fontSize: '16px',
                      outline: 'none',
                      transition: 'border-color 0.2s',
                      boxSizing: 'border-box'
                    }}
                  />
                  <button aria-label={showPassword ? 'Hide password' : 'Show password'}
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      color: '#6B6B6B'
                    }}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}

            {/* Confirm Password Field (Sign Up only) */}
            {mode === 'signup' && (
              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="sc-auth-confirm" style={{
                  display: 'block',
                  fontSize: '14px',
                  fontWeight: '500',
                  marginBottom: '8px',
                  color: '#111111'
                }}>
                  Confirm Password
                </label>
                <div style={{
                  position: 'relative'
                }}>
                  <Lock size={18} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#6B6B6B'
                  }} />
                  <input id="sc-auth-confirm"
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    value={formData.confirmPassword}
                    onChange={handleInputChange}
                    placeholder="••••••••"
                    required
                    style={{
                      width: '100%',
                      padding: '12px 40px',
                      borderRadius: '12px',
                      border: '2px solid #111111',
                      fontSize: '16px',
                      outline: 'none',
                      transition: 'border-color 0.2s',
                      boxSizing: 'border-box'
                    }}
                  />
                  <button aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      color: '#6B6B6B'
                    }}
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'signup' && (
              <label htmlFor="sc-auth-terms" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', margin: '4px 0 18px', fontSize: '13px', lineHeight: 1.45, color: '#4A4A4A', cursor: 'pointer' }}>
                <input
                  id="sc-auth-terms"
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => { setAgreedToTerms(e.target.checked); setError(''); }}
                  style={{ width: '18px', height: '18px', marginTop: '1px', flexShrink: 0 }}
                />
                <span>
                  I agree to the{' '}
                  <button type="button" onClick={(e) => { e.preventDefault(); onShowTerms && onShowTerms(); }} style={{ background: 'none', border: 'none', padding: 0, color: '#111111', fontWeight: 700, textDecoration: 'underline', textDecorationColor: '#FFC20E', textDecorationThickness: '3px', cursor: 'pointer', font: 'inherit' }}>Terms of Service</button>
                  {' '}and{' '}
                  <button type="button" onClick={(e) => { e.preventDefault(); onShowPrivacy && onShowPrivacy(); }} style={{ background: 'none', border: 'none', padding: 0, color: '#111111', fontWeight: 700, textDecoration: 'underline', textDecorationColor: '#FFC20E', textDecorationThickness: '3px', cursor: 'pointer', font: 'inherit' }}>Privacy Policy</button>
                  , including zero tolerance for objectionable content and abusive behavior.
                </span>
              </label>
            )}

            {/* Forgot Password Link */}
            {mode === 'signin' && (
              <div style={{
                textAlign: 'right',
                marginBottom: '20px'
              }}>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                    setSuccess('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#111111',
                    textDecoration: 'underline',
                    textDecorationColor: '#FFC20E',
                    textDecorationThickness: '3px',
                    fontSize: '14px',
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Forgot password?
                </button>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '12px',
                border: 'none',
                background: loading ? '#E2E2E2' : '#111111',
                color: 'white',
                fontSize: '16px',
                fontWeight: '600',
                cursor: loading ? 'default' : 'pointer',
                marginBottom: '16px',
                transition: 'background 0.2s'
              }}
            >
              {loading 
                ? 'Please wait...' 
                : mode === 'signin' 
                ? 'Sign In' 
                : mode === 'signup' 
                ? 'Create Account' 
                : 'Send Reset Email'}
            </button>
          </form>


          {/* Switch Mode */}
          <div style={{
            textAlign: 'center',
            marginTop: '24px',
            paddingTop: '16px',
            borderTop: '1px solid #f0f0f0'
          }}>
            {mode === 'signin' ? (
              <p style={{
                fontSize: '14px',
                color: '#4A4A4A'
              }}>
                Don't have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError('');
                    setSuccess('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#111111',
                    textDecoration: 'underline',
                    textDecorationColor: '#FFC20E',
                    textDecorationThickness: '3px',
                    cursor: 'pointer',
                    fontWeight: '600',
                    textDecoration: 'underline'
                  }}
                >
                  Sign Up
                </button>
              </p>
            ) : mode === 'signup' ? (
              <p style={{
                fontSize: '14px',
                color: '#4A4A4A'
              }}>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                    setSuccess('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#111111',
                    textDecoration: 'underline',
                    textDecorationColor: '#FFC20E',
                    textDecorationThickness: '3px',
                    cursor: 'pointer',
                    fontWeight: '600',
                    textDecoration: 'underline'
                  }}
                >
                  Sign In
                </button>
              </p>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setSuccess('');
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#111111',
                    textDecoration: 'underline',
                    textDecorationColor: '#FFC20E',
                    textDecorationThickness: '3px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  textDecoration: 'underline'
                }}
              >
                Back to Sign In
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthModal;
