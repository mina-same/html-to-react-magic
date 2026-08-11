import { apiFetch } from "./api";
import type {
  Employee,
  Task,
  Donation,
  Influencer,
  Campaign,
} from "@/components/association/types";

// ── Employees ──────────────────────────────────────────────────
export const employeesDb = {
  async list(assocId: string): Promise<Employee[]> {
    return apiFetch(`/api/employees?assocId=${assocId}`);
  },
  async create(assocId: string, data: Omit<Employee, "id">): Promise<Employee | null> {
    return apiFetch(`/api/employees?assocId=${assocId}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  async createAccount(data: {
    assocId: string;
    email: string;
    password: string;
    name: string;
    role: string;
    status: string;
  }): Promise<{ id: string }> {
    return apiFetch(`/api/employees/account`, { method: "POST", body: JSON.stringify(data) });
  },
  async update(id: number, data: Partial<Omit<Employee, "id">>): Promise<void> {
    await apiFetch(`/api/employees/${id}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  async delete(id: number): Promise<void> {
    await apiFetch(`/api/employees/${id}`, { method: "DELETE" });
  },
};

// ── Tasks ──────────────────────────────────────────────────────
export const tasksDb = {
  async list(assocId: string): Promise<Task[]> {
    return apiFetch(`/api/tasks?assocId=${assocId}`);
  },
  async create(assocId: string, data: Omit<Task, "id">): Promise<Task | null> {
    return apiFetch(`/api/tasks?assocId=${assocId}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  async update(id: number, data: Partial<Omit<Task, "id">>): Promise<void> {
    await apiFetch(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  async delete(id: number): Promise<void> {
    await apiFetch(`/api/tasks/${id}`, { method: "DELETE" });
  },
};

// ── Donations ──────────────────────────────────────────────────
export const donationsDb = {
  async list(assocId: string): Promise<Donation[]> {
    try {
      return await apiFetch(`/api/donations?assocId=${assocId}`);
    } catch (e) {
      console.error("Error in donationsDb.list:", e);
      return [];
    }
  },
  async create(assocId: string, donationData: Omit<Donation, "id">): Promise<Donation | null> {
    try {
      return await apiFetch(`/api/donations?assocId=${assocId}`, {
        method: "POST",
        body: JSON.stringify(donationData),
      });
    } catch (e) {
      console.error("Error in donationsDb.create:", e);
      return null;
    }
  },
};

// ── Influencers (global) ───────────────────────────────────────
export const influencersDb = {
  async list(): Promise<Influencer[]> {
    return apiFetch(`/api/influencers`);
  },
  async create(data: Omit<Influencer, "id">): Promise<Influencer | null> {
    return apiFetch(`/api/influencers`, { method: "POST", body: JSON.stringify(data) });
  },
  async update(id: number, data: Partial<Omit<Influencer, "id">>): Promise<void> {
    await apiFetch(`/api/influencers/${id}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  async delete(id: number): Promise<void> {
    await apiFetch(`/api/influencers/${id}`, { method: "DELETE" });
  },
};

// ── Campaigns ──────────────────────────────────────────────────
export const campaignsDb = {
  async list(assocId: string): Promise<Campaign[]> {
    return apiFetch(`/api/campaigns?assocId=${assocId}`);
  },
  async create(assocId: string, data: Omit<Campaign, "id">): Promise<Campaign | null> {
    return apiFetch(`/api/campaigns?assocId=${assocId}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
};

// ── Campaign Requests ──────────────────────────────────────────
export const requestsDb = {
  async create(
    assocId: string,
    influencerId: number,
    payload: { type: string; budget: number; startDate: string; duration: string; message: string },
  ): Promise<void> {
    await apiFetch(`/api/campaign-requests`, {
      method: "POST",
      body: JSON.stringify({ assocId, influencerId, ...payload }),
    });
  },
};

// ── Admin: Orgs ──────────────────────────────────────────────
export type AdminOrg = {
  id: string;
  name: string;
  license: string;
  region: string;
  phone: string;
  email: string;
  description: string;
  status: "active" | "new" | "pending" | "suspended";
  verified: boolean;
  date: string;
};

export const adminOrgsDb = {
  async list(): Promise<AdminOrg[]> {
    return apiFetch(`/api/orgs`);
  },
  async create(data: {
    email: string;
    password: string;
    assocName: string;
    license: string;
    region: string;
    phone: string;
    status: string;
  }): Promise<{ id: string }> {
    return apiFetch(`/api/orgs`, { method: "POST", body: JSON.stringify(data) });
  },
  async upsert(
    id: string,
    name: string,
    fields: Omit<AdminOrg, "id" | "name" | "date" | "verified">,
  ): Promise<void> {
    await apiFetch(`/api/orgs/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name, ...fields }),
    });
  },
  async setStatus(id: string, status: AdminOrg["status"]): Promise<void> {
    await apiFetch(`/api/orgs/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
  },
};

// ── Associations (profile) ──────────────────────────────────────
export interface Association {
  id: string;
  license: string;
  region: string;
  phone: string;
  email: string;
  description: string;
  status: "active" | "new" | "pending" | "suspended";
  verified: boolean;
  updated_at: string;
}

export const associationsDb = {
  async get(id: string): Promise<Association | null> {
    return apiFetch(`/api/associations/${id}`);
  },
  async upsert(
    id: string,
    fields: Partial<Omit<Association, "id" | "updated_at" | "status" | "verified">>,
  ) {
    await apiFetch(`/api/associations/${id}/onboarding`, {
      method: "POST",
      body: JSON.stringify(fields),
    });
  },
};

// ── Association Profile Context ──────────────────────────────
export type GeneratedContentItem = {
  text: string;
  visualDesc?: string;
  imageHeadline?: string;
  imageUrl?: string;
  imageRawUrl?: string;
  imageBase64?: string;
  videoUrl?: string;
  audioUrl?: string;
  slideFrames?: number[];
  showLogo?: boolean;
  logoOverlayUrl?: string;
  logoAnimation?: string;
  logoPosition?: string;
  brandColors?: string[];
  transitionStyle?: string;
  showOutro?: boolean;
};
export type GeneratedContent = Record<
  "post" | "story" | "donation" | "video",
  GeneratedContentItem
>;

export interface ContentGeneration {
  id: number;
  prompt: string;
  content: GeneratedContent;
  createdAt: string;
  tokensUsed: number;
}

export const contentGenerationsDb = {
  async list(assocId: string): Promise<ContentGeneration[]> {
    return apiFetch(`/api/content-generations?assocId=${assocId}`);
  },
  async get(id: number): Promise<ContentGeneration | null> {
    return apiFetch(`/api/content-generations/${id}`);
  },
  async create(
    assocId: string,
    prompt: string,
    content: GeneratedContent,
    tokensUsed = 0,
  ): Promise<ContentGeneration | null> {
    return apiFetch(`/api/content-generations?assocId=${assocId}`, {
      method: "POST",
      body: JSON.stringify({ prompt, content, tokensUsed }),
    });
  },
  async updatePrompt(id: number, prompt: string): Promise<void> {
    await apiFetch(`/api/content-generations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ prompt }),
    });
  },
  async update(
    id: number,
    content: GeneratedContent,
    tokensUsed?: number,
    prompt?: string,
  ): Promise<void> {
    await apiFetch(`/api/content-generations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ content, tokensUsed, prompt }),
    });
  },
  async bulkDelete(ids: number[]): Promise<void> {
    await apiFetch(`/api/content-generations/bulk-delete`, {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
  },
};

export interface AssocProfile {
  description: string | null;
  ai_summary: string | null;
  ai_ideas: string[] | null;
  ai_pain_points: string[] | null;
  ai_content: GeneratedContent | null;
  pdf_url: string | null;
  ai_brand: string | null;
  openai_file_id: string | null;
  logo_url: string | null;
}

export const assocProfileDb = {
  async get(id: string): Promise<AssocProfile | null> {
    return apiFetch(`/api/associations/${id}`);
  },
  async update(
    id: string,
    description: string,
    aiResult?: { summary: string; ideas: string[]; painPoints: string[] },
  ) {
    await apiFetch(`/api/associations/${id}/description`, {
      method: "PATCH",
      body: JSON.stringify({ description, aiResult }),
    });
  },
  async saveContent(id: string, content: GeneratedContent) {
    await apiFetch(`/api/associations/${id}/content`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    });
  },
  async savePdfUrl(id: string, pdfUrl: string) {
    await apiFetch(`/api/associations/${id}/pdf-url`, {
      method: "PATCH",
      body: JSON.stringify({ pdfUrl }),
    });
  },
  async saveBrand(id: string, brand: string) {
    await apiFetch(`/api/associations/${id}/brand`, {
      method: "PATCH",
      body: JSON.stringify({ brand }),
    });
  },
  async saveOpenAiFileId(id: string, openaiFileId: string) {
    await apiFetch(`/api/associations/${id}/openai-file-id`, {
      method: "PATCH",
      body: JSON.stringify({ openaiFileId }),
    });
  },
  async saveLogo(id: string, logoUrl: string) {
    await apiFetch(`/api/associations/${id}/logo-url`, {
      method: "PATCH",
      body: JSON.stringify({ logoUrl }),
    });
  },
};

// ── Admin: Campaign requests with joined names ─────────────────
export type AdminRequest = {
  id: number;
  orgId: string;
  infId: number;
  orgName: string;
  infName: string;
  type: string;
  budget: number;
  date: string;
  duration: string;
  message: string;
  status: "pending" | "matched" | "completed" | "rejected" | "approved";
};

export const adminRequestsDb = {
  async list(): Promise<AdminRequest[]> {
    return apiFetch(`/api/campaign-requests`);
  },
  async update(
    id: number,
    fields: Partial<Pick<AdminRequest, "type" | "budget" | "duration" | "message" | "status">>,
  ): Promise<void> {
    await apiFetch(`/api/campaign-requests/${id}`, {
      method: "PATCH",
      body: JSON.stringify(fields),
    });
  },
};

// ── Admin: Matches with joined names ──────────────────────────
export type AdminMatch = {
  id: number;
  orgId: string;
  infId: number;
  orgName: string;
  infName: string;
  value: number;
  status: "active" | "pending" | "completed";
  notes: string;
  date: string;
};

export const adminMatchesDb = {
  async list(): Promise<AdminMatch[]> {
    return apiFetch(`/api/matches`);
  },
  async create(fields: {
    assocId: string;
    infId: number;
    budget: number;
    notes: string;
    startDate: string;
  }): Promise<number | null> {
    const res = await apiFetch<{ id: number }>(`/api/matches`, {
      method: "POST",
      body: JSON.stringify(fields),
    });
    return res?.id ?? null;
  },
  async update(
    id: number,
    fields: Partial<Pick<AdminMatch, "status" | "value" | "notes">>,
  ): Promise<void> {
    await apiFetch(`/api/matches/${id}`, { method: "PATCH", body: JSON.stringify(fields) });
  },
};
