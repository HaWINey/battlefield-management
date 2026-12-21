import { EQUIPE } from "@/lib/equipe";
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";
import { requireRole, assignableRoles, canEditUser } from "@/lib/session";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Role } from "@prisma/client";
import { UserForm } from "./user-form";
import { AccessToggle } from "./access-toggle";

const ROLE_LABEL: Record<Role, string> = {
  SUPERADMIN: "Super-admin",
  ADMIN: "Administrateur",
  OFFICE: "Bureau",
  FIELD: "Chantier",
  CHARGE_PROJET: "Chargé de projet",
  COMPTABLE: "Comptable",
  VENDEUR_PAP: "Vendeur porte-à-porte",
  SOUS_TRAITANT: "Sous-traitant (portail)",
};

export default async function UtilisateursPage() {
  const actor = await requireRole("ADMIN");
  // Les comptes du portail des sous-traitants se gèrent depuis la fiche du sous-traitant.
  // Champs affichés et édités seulement : jamais passwordHash ni les secrets du compte vers le navigateur (L1-05).
  const users = await prisma.user.findMany({
    where: { ...EQUIPE, ...membreDe(await getOrgId()) },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  });

  const roleOptions = assignableRoles(actor.role).map((r) => ({
    value: r,
    label: ROLE_LABEL[r],
  }));

  return (
    <div>
      <PageHeader
        title="Utilisateurs"
        description={`${users.length} compte(s) — donnez ou retirez l'accès`}
      >
        <UserForm roleOptions={roleOptions} />
      </PageHeader>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nom</TableHead>
              <TableHead>Courriel</TableHead>
              <TableHead>Rôle</TableHead>
              <TableHead>Accès</TableHead>
              <TableHead>Créé le</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => {
              const editable = canEditUser(actor.role, u.role);
              return (
                <TableRow key={u.id}>
                  <TableCell className="font-medium">
                    {u.name}
                    {u.id === actor.id && (
                      <span className="ml-2 text-xs text-muted-foreground">(vous)</span>
                    )}
                  </TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>
                    <Badge variant={u.role === "SUPERADMIN" ? "default" : "outline"}>
                      {ROLE_LABEL[u.role]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {u.active ? (
                      <Badge variant="success">Actif</Badge>
                    ) : (
                      <Badge variant="muted">Désactivé</Badge>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(u.createdAt)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      {editable && <UserForm user={u} roleOptions={roleOptions} />}
                      {editable && u.id !== actor.id && (
                        <AccessToggle id={u.id} active={u.active} />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
