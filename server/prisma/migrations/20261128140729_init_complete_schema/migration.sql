-- CreateEnum
CREATE TYPE "Clearance" AS ENUM ('Internal', 'Confidential');

-- CreateEnum
CREATE TYPE "WorkItemStatus" AS ENUM ('Open', 'Closed');

-- CreateEnum
CREATE TYPE "DecisionStatus" AS ENUM ('Draft', 'Approved');

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('Pending', 'Approved', 'Rejected');

-- CreateEnum
CREATE TYPE "NotificationActionState" AS ENUM ('Active', 'Withdrawn_Review');

-- CreateEnum
CREATE TYPE "RoleSeatType" AS ENUM ('HR', 'TEAM_LEAD');

-- CreateEnum
CREATE TYPE "ExecutionProgressState" AS ENUM ('Not_Started', 'In_Progress', 'Blocked', 'Completed');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "admin_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "employee_code" TEXT NOT NULL,
    "user_id" TEXT,
    "team" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "manager_id" TEXT,
    "clearance" "Clearance" NOT NULL DEFAULT 'Internal',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_requests" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "requested_team" TEXT NOT NULL,
    "requested_role" TEXT NOT NULL,
    "target_manager_id" TEXT,
    "claimed_employee_id" TEXT,
    "status" "OnboardingStatus" NOT NULL DEFAULT 'Pending',
    "reviewed_by_user_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "onboarding_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_items" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "work_code" TEXT NOT NULL,
    "program_code" TEXT NOT NULL,
    "deliverable" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "status" "WorkItemStatus" NOT NULL,
    "due_date" TIMESTAMP(3) NOT NULL,
    "visibility" "Clearance" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dependencies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "dependent_work_id" TEXT NOT NULL,
    "prerequisite_work_id" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "decision_code" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "program_code" TEXT NOT NULL,
    "root_work_id" TEXT NOT NULL,
    "decider_id" TEXT NOT NULL,
    "decision_type" TEXT NOT NULL,
    "status" "DecisionStatus" NOT NULL,
    "visibility" "Clearance" NOT NULL,
    "reverses_decision_id" TEXT,
    "decision_text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impact_notifications" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "decision_id" TEXT NOT NULL,
    "recipient_employee_id" TEXT NOT NULL,
    "action_state" "NotificationActionState" NOT NULL DEFAULT 'Active',
    "safe_context_summary" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "impact_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impact_notification_items" (
    "id" TEXT NOT NULL,
    "notification_id" TEXT NOT NULL,
    "work_item_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "impact_notification_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbook_rules" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "rule_code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workbook_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_seats" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "seat_code" TEXT NOT NULL,
    "seat_type" "RoleSeatType" NOT NULL,
    "active_user_id" TEXT,
    "active_employee_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_seats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_team_assignments" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "role_seat_id" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "assigned_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hr_team_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_execution_progress" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "work_item_id" TEXT NOT NULL,
    "last_decision_id" TEXT,
    "progress_state" "ExecutionProgressState" NOT NULL DEFAULT 'Not_Started',
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "updated_by_employee_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_execution_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "companies_slug_key" ON "companies"("slug");

-- CreateIndex
CREATE INDEX "companies_admin_user_id_idx" ON "companies"("admin_user_id");

-- CreateIndex
CREATE INDEX "employees_company_id_team_idx" ON "employees"("company_id", "team");

-- CreateIndex
CREATE INDEX "employees_manager_id_idx" ON "employees"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_employee_code_key" ON "employees"("company_id", "employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_user_id_key" ON "employees"("company_id", "user_id");

-- CreateIndex
CREATE INDEX "onboarding_requests_company_id_status_target_manager_id_idx" ON "onboarding_requests"("company_id", "status", "target_manager_id");

-- CreateIndex
CREATE INDEX "onboarding_requests_user_id_idx" ON "onboarding_requests"("user_id");

-- CreateIndex
CREATE INDEX "work_items_company_id_owner_id_idx" ON "work_items"("company_id", "owner_id");

-- CreateIndex
CREATE INDEX "work_items_company_id_program_code_idx" ON "work_items"("company_id", "program_code");

-- CreateIndex
CREATE UNIQUE INDEX "work_items_company_id_work_code_key" ON "work_items"("company_id", "work_code");

-- CreateIndex
CREATE INDEX "dependencies_prerequisite_work_id_idx" ON "dependencies"("prerequisite_work_id");

-- CreateIndex
CREATE INDEX "dependencies_dependent_work_id_idx" ON "dependencies"("dependent_work_id");

-- CreateIndex
CREATE UNIQUE INDEX "dependencies_company_id_dependent_work_id_prerequisite_work_key" ON "dependencies"("company_id", "dependent_work_id", "prerequisite_work_id", "relationship");

-- CreateIndex
CREATE INDEX "decisions_company_id_status_root_work_id_idx" ON "decisions"("company_id", "status", "root_work_id");

-- CreateIndex
CREATE UNIQUE INDEX "decisions_company_id_decision_code_key" ON "decisions"("company_id", "decision_code");

-- CreateIndex
CREATE INDEX "impact_notifications_company_id_recipient_employee_id_idx" ON "impact_notifications"("company_id", "recipient_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "impact_notifications_decision_id_recipient_employee_id_key" ON "impact_notifications"("decision_id", "recipient_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "impact_notification_items_notification_id_work_item_id_key" ON "impact_notification_items"("notification_id", "work_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "workbook_rules_company_id_rule_code_key" ON "workbook_rules"("company_id", "rule_code");

-- CreateIndex
CREATE INDEX "role_seats_company_id_idx" ON "role_seats"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_seats_company_id_seat_code_key" ON "role_seats"("company_id", "seat_code");

-- CreateIndex
CREATE INDEX "hr_team_assignments_company_id_idx" ON "hr_team_assignments"("company_id");

-- CreateIndex
CREATE INDEX "hr_team_assignments_role_seat_id_team_idx" ON "hr_team_assignments"("role_seat_id", "team");

-- CreateIndex
CREATE UNIQUE INDEX "hr_team_assignments_role_seat_id_team_key" ON "hr_team_assignments"("role_seat_id", "team");

-- CreateIndex
CREATE UNIQUE INDEX "work_execution_progress_work_item_id_key" ON "work_execution_progress"("work_item_id");

-- CreateIndex
CREATE INDEX "work_execution_progress_company_id_work_item_id_idx" ON "work_execution_progress"("company_id", "work_item_id");

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_requests" ADD CONSTRAINT "onboarding_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_requests" ADD CONSTRAINT "onboarding_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_requests" ADD CONSTRAINT "onboarding_requests_target_manager_id_fkey" FOREIGN KEY ("target_manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_requests" ADD CONSTRAINT "onboarding_requests_claimed_employee_id_fkey" FOREIGN KEY ("claimed_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_requests" ADD CONSTRAINT "onboarding_requests_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dependencies" ADD CONSTRAINT "dependencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dependencies" ADD CONSTRAINT "dependencies_dependent_work_id_fkey" FOREIGN KEY ("dependent_work_id") REFERENCES "work_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dependencies" ADD CONSTRAINT "dependencies_prerequisite_work_id_fkey" FOREIGN KEY ("prerequisite_work_id") REFERENCES "work_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_root_work_id_fkey" FOREIGN KEY ("root_work_id") REFERENCES "work_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_decider_id_fkey" FOREIGN KEY ("decider_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_reverses_decision_id_fkey" FOREIGN KEY ("reverses_decision_id") REFERENCES "decisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_notifications" ADD CONSTRAINT "impact_notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_notifications" ADD CONSTRAINT "impact_notifications_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "decisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_notifications" ADD CONSTRAINT "impact_notifications_recipient_employee_id_fkey" FOREIGN KEY ("recipient_employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_notification_items" ADD CONSTRAINT "impact_notification_items_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "impact_notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_notification_items" ADD CONSTRAINT "impact_notification_items_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbook_rules" ADD CONSTRAINT "workbook_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_seats" ADD CONSTRAINT "role_seats_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_seats" ADD CONSTRAINT "role_seats_active_user_id_fkey" FOREIGN KEY ("active_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_seats" ADD CONSTRAINT "role_seats_active_employee_id_fkey" FOREIGN KEY ("active_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_team_assignments" ADD CONSTRAINT "hr_team_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_team_assignments" ADD CONSTRAINT "hr_team_assignments_role_seat_id_fkey" FOREIGN KEY ("role_seat_id") REFERENCES "role_seats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_team_assignments" ADD CONSTRAINT "hr_team_assignments_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_execution_progress" ADD CONSTRAINT "work_execution_progress_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_execution_progress" ADD CONSTRAINT "work_execution_progress_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_execution_progress" ADD CONSTRAINT "work_execution_progress_last_decision_id_fkey" FOREIGN KEY ("last_decision_id") REFERENCES "decisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_execution_progress" ADD CONSTRAINT "work_execution_progress_updated_by_employee_id_fkey" FOREIGN KEY ("updated_by_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
