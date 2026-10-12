import { useEffect, useState } from 'react';
import { getMe, googleLoginUser, loginUser, logoutUser, registerUser } from '../api/auth';
import { AuthContext } from './auth-context';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getMe()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function register(fields) {
    const data = await registerUser(fields);
    setUser(data.user?.emailVerified ? data.user : null);
    return data;
  }

  async function login(fields) {
    const data = await loginUser(fields);
    setUser(data.user);
    return data;
  }

  async function loginWithGoogle(credential) {
    const data = await googleLoginUser(credential);
    setUser(data.user);
    return data;
  }

  async function logout() {
    await logoutUser();
    setUser(null);
  }

  function updateUser(updatedUser) {
    setUser(updatedUser);
  }

  return (
    <AuthContext.Provider value={{ user, loading, register, login, loginWithGoogle, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}
