import type { HttpResult, RequestOptions } from "../http/HttpClient";
import type { StaffArea, StaffFunction } from "@meucardapio/shared-types/constants";
import type { NewStaffInput, TeamUser } from "../domain/users";

export interface UsersGateway {
  list(): Promise<HttpResult<{ users: TeamUser[] }>>;
  inviteStaff(input: NewStaffInput): Promise<HttpResult<unknown>>;
  updateAccess(id: string, access: { staffFunction: StaffFunction; areas: StaffArea[] }): Promise<HttpResult<{ user: TeamUser }>>;
  remove(id: string, options?: RequestOptions): Promise<HttpResult<unknown>>;
}
