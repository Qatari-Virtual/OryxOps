import { createSlice, createAsyncThunk, type PayloadAction } from "@reduxjs/toolkit";
import { api } from "../../api/client";
import { SSO_ID_TOKEN_KEY } from "../../lib/sso";

interface AuthState {
  user: any | null;
  token: string | null;
  loading: boolean;
  error: string | null;
}

const getStoredToken = (): string | null => {
  const token = localStorage.getItem("token");
  if (!token || token === "undefined" || token === "null") {
    return null;
  }
  return token;
};

const initialState: AuthState = {
  user: null,
  token: getStoredToken(),
  loading: false,
  error: null,
};

export const login = createAsyncThunk(
  "auth/login",
  async (credentials: { email: string; password: string }) => {
    const data = await api.post<{ access_token: string }>("/auth/login", {
      ...credentials,
      email: credentials.email.trim(),
    });
    localStorage.setItem("token", data.access_token);
    localStorage.removeItem(SSO_ID_TOKEN_KEY);
    return data;
  },
);

export const fetchMe = createAsyncThunk("auth/fetchMe", async () => {
  return api.get<any>("/auth/me");
});

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    logout(state) {
      state.user = null;
      state.token = null;
      localStorage.removeItem("token");
      localStorage.removeItem(SSO_ID_TOKEN_KEY);
    },
    ssoLogin(
      state,
      action: PayloadAction<{ token: string; idToken: string | null }>,
    ) {
      state.user = null;
      state.token = action.payload.token;
      state.error = null;
      localStorage.setItem("token", action.payload.token);
      if (action.payload.idToken) {
        localStorage.setItem(SSO_ID_TOKEN_KEY, action.payload.idToken);
      }
    },
    clearError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(login.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        state.loading = false;
        state.token = action.payload.access_token;
      })
      .addCase(login.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || "Login failed";
      })
      .addCase(fetchMe.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchMe.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload;
      })
      .addCase(fetchMe.rejected, (state, action) => {
        state.loading = false;
        state.token = null;
        localStorage.removeItem("token");
      });
  },
});

export const { logout, ssoLogin, clearError } = authSlice.actions;
export default authSlice.reducer;
