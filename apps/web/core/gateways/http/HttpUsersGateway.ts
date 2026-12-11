import type { HttpClient, RequestOptions } from "../../http/HttpClient";
import type { UsersGateway } from "../UsersGateway";
import type { StaffArea, StaffFunction } from "@meucardapio/shared-types/constants";
import type { NewStaffInput, TeamUser } from "../../domain/users";

export class HttpUsersGateway implements UsersGateway {
  constructor(private readonly http: HttpClient) {}

  list() {
    return this.http.get<{ users: TeamUser[] }>("/api/users");
  }

  inviteStaff(input: NewStaffInput) {
    return this.http.post("/api/users", { ...input, role: "STAFF" });
  }

  updateAccess(id: string, access: { staffFunction: StaffFunction; areas: StaffArea[] }) {
    return this.http.put<{ user: TeamUser }>(`/api/users/${encodeURIComponent(id)}/access`, access);
  }

  remove(id: string, options?: RequestOptions) {
    return this.http.post(`/api/users/${id}/delete`, undefined, options);
  }
}
