import { createSlice, createAsyncThunk, type PayloadAction } from "@reduxjs/toolkit";
import { api } from "../../api/client";
import { SSO_ID_TOKEN_KEY } from "../../lib/sso";
import type { AuthUser } from "../../types/auth";

interface AuthState {
  user: AuthUser | null;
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

export const fetchMe = createAsyncThunk("auth/fetchMe", async () => {
  return api.get<AuthUser>("/auth/me");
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
  },
  extraReducers: (builder) => {
    builder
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

export const { logout, ssoLogin } = authSlice.actions;
export default authSlice.reducer;
