import { Router, Response } from "express";
import { Pool } from "pg";
import dotenv from "dotenv";

import {
  authMiddleware,
  AuthenticatedRequest,
} from "../middleware/auth";

dotenv.config();

const router = Router();

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const stringConditions = [
  "is",
  "is not",
  "contain",
  "does not contain",
  "starts with",
  "ends with",
  "is empty",
  "is not empty",
];

const dateConditions = [
  "is",
  "before",
  "after",
  "is empty",
  "is not empty",
];

// UUID validation
// Accepts normal UUID format including test UUIDs such as:
// aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa
const isValidUUID = (value: string) => {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
};

const isValidDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
};

router.post(
  "/query",
  authMiddleware,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.currentUser!;

      // =====================================
      // PAGINATION
      // =====================================

      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 20);

      if (!Number.isInteger(page) || page < 1) {
        return res.status(400).json({
          message: "page must be an integer greater than or equal to 1",
          statusCode: 400,
        });
      }

      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        return res.status(400).json({
          message: "limit must be between 1 and 100",
          statusCode: 400,
        });
      }

      const offset = (page - 1) * limit;

      // =====================================
      // SORTING
      // =====================================

      const sortBy = String(req.query.sortBy ?? "createdAt");

      const sortDirection = String(
        req.query.sortDirection ?? "desc"
      ).toLowerCase();

      if (!["createdAt", "followUpDate"].includes(sortBy)) {
        return res.status(400).json({
          message: 'sortBy must be "followUpDate" or "createdAt"',
          statusCode: 400,
        });
      }

      if (!["asc", "desc"].includes(sortDirection)) {
        return res.status(400).json({
          message: 'sortDirection must be "asc" or "desc"',
          statusCode: 400,
        });
      }

      const sortColumn =
        sortBy === "createdAt"
          ? "created_at"
          : "follow_up_date";

      // =====================================
      // BASE WHERE
      // =====================================

      const whereConditions: string[] = [
        "leads.tenant_id = $1",
      ];

      const queryParams: any[] = [
        currentUser.tenantId,
      ];

      // =====================================
      // AGENT VISIBILITY
      // =====================================

      if (currentUser.role === "agent") {
        const param = queryParams.length + 1;

        whereConditions.push(
          `leads.assigned_to = $${param}`
        );

        queryParams.push(currentUser.userId);
      }

      // =====================================
      // FREE TEXT SEARCH
      // =====================================

      const q =
        typeof req.body.q === "string"
          ? req.body.q.trim()
          : "";

      if (q) {
        const param = queryParams.length + 1;

        whereConditions.push(`
          (
            leads.name ILIKE $${param}
            OR leads.phone ILIKE $${param}
            OR leads.email ILIKE $${param}
            OR leads.e164 ILIKE $${param}
          )
        `);

        queryParams.push(`%${q}%`);
      }

      // =====================================
      // FILTERS
      // =====================================

      const filters = Array.isArray(req.body.filters)
        ? req.body.filters
        : [];

      const logic =
        req.body.logic === "OR"
          ? "OR"
          : "AND";

      const filterConditions: string[] = [];

      for (const filter of filters) {
        const fieldId = filter?.fieldId;
        const fieldType = filter?.fieldType;
        const condition = filter?.condition;
        const value = filter?.value;

        if (!fieldId || !condition) {
          return res.status(400).json({
            message: "fieldId and condition are required",
            statusCode: 400,
          });
        }

        // =====================================
        // NAME
        // =====================================

        if (fieldId === "name") {
          if (fieldType !== "string") {
            return res.status(400).json({
              message: "name must use fieldType string",
              statusCode: 400,
            });
          }

          if (!stringConditions.includes(condition)) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for name`,
              statusCode: 400,
            });
          }

          if (condition === "is empty") {
            filterConditions.push(
              `(leads.name IS NULL OR leads.name = '')`
            );
            continue;
          }

          if (condition === "is not empty") {
            filterConditions.push(
              `(leads.name IS NOT NULL AND leads.name <> '')`
            );
            continue;
          }

          if (value === undefined) {
            return res.status(400).json({
              message: "value is required",
              statusCode: 400,
            });
          }

          const param = queryParams.length + 1;

          switch (condition) {
            case "is":
              filterConditions.push(
                `leads.name ILIKE $${param}`
              );
              queryParams.push(value);
              break;

            case "is not":
              filterConditions.push(
                `(leads.name IS NULL OR leads.name NOT ILIKE $${param})`
              );
              queryParams.push(value);
              break;

            case "contain":
              filterConditions.push(
                `leads.name ILIKE $${param}`
              );
              queryParams.push(`%${value}%`);
              break;

            case "does not contain":
              filterConditions.push(
                `(leads.name IS NULL OR leads.name NOT ILIKE $${param})`
              );
              queryParams.push(`%${value}%`);
              break;

            case "starts with":
              filterConditions.push(
                `leads.name ILIKE $${param}`
              );
              queryParams.push(`${value}%`);
              break;

            case "ends with":
              filterConditions.push(
                `leads.name ILIKE $${param}`
              );
              queryParams.push(`%${value}`);
              break;
          }

          continue;
        }

        // =====================================
        // PHONE
        // =====================================

        if (fieldId === "phone") {
          if (fieldType !== "string") {
            return res.status(400).json({
              message: "phone must use fieldType string",
              statusCode: 400,
            });
          }

          if (!stringConditions.includes(condition)) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for phone`,
              statusCode: 400,
            });
          }

          if (condition === "is empty") {
            filterConditions.push(
              `(leads.phone IS NULL OR leads.phone = '')`
            );
            continue;
          }

          if (condition === "is not empty") {
            filterConditions.push(
              `(leads.phone IS NOT NULL AND leads.phone <> '')`
            );
            continue;
          }

          if (value === undefined) {
            return res.status(400).json({
              message: "value is required",
              statusCode: 400,
            });
          }

          const param = queryParams.length + 1;

          switch (condition) {
            case "is":
              filterConditions.push(
                `leads.phone ILIKE $${param}`
              );
              queryParams.push(value);
              break;

            case "is not":
              filterConditions.push(
                `(leads.phone IS NULL OR leads.phone NOT ILIKE $${param})`
              );
              queryParams.push(value);
              break;

            case "contain":
              filterConditions.push(
                `leads.phone ILIKE $${param}`
              );
              queryParams.push(`%${value}%`);
              break;

            case "does not contain":
              filterConditions.push(
                `(leads.phone IS NULL OR leads.phone NOT ILIKE $${param})`
              );
              queryParams.push(`%${value}%`);
              break;

            case "starts with":
              filterConditions.push(
                `leads.phone ILIKE $${param}`
              );
              queryParams.push(`${value}%`);
              break;

            case "ends with":
              filterConditions.push(
                `leads.phone ILIKE $${param}`
              );
              queryParams.push(`%${value}`);
              break;
          }

          continue;
        }

        // =====================================
        // EMAIL
        // =====================================

        if (fieldId === "email") {
          if (fieldType !== "string") {
            return res.status(400).json({
              message: "email must use fieldType string",
              statusCode: 400,
            });
          }

          if (!stringConditions.includes(condition)) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for email`,
              statusCode: 400,
            });
          }

          if (condition === "is empty") {
            filterConditions.push(
              `(leads.email IS NULL OR leads.email = '')`
            );
            continue;
          }

          if (condition === "is not empty") {
            filterConditions.push(
              `(leads.email IS NOT NULL AND leads.email <> '')`
            );
            continue;
          }

          if (value === undefined) {
            return res.status(400).json({
              message: "value is required",
              statusCode: 400,
            });
          }

          const param = queryParams.length + 1;

          switch (condition) {
            case "is":
              filterConditions.push(
                `leads.email ILIKE $${param}`
              );
              queryParams.push(value);
              break;

            case "is not":
              filterConditions.push(
                `(leads.email IS NULL OR leads.email NOT ILIKE $${param})`
              );
              queryParams.push(value);
              break;

            case "contain":
              filterConditions.push(
                `leads.email ILIKE $${param}`
              );
              queryParams.push(`%${value}%`);
              break;

            case "does not contain":
              filterConditions.push(
                `(leads.email IS NULL OR leads.email NOT ILIKE $${param})`
              );
              queryParams.push(`%${value}%`);
              break;

            case "starts with":
              filterConditions.push(
                `leads.email ILIKE $${param}`
              );
              queryParams.push(`${value}%`);
              break;

            case "ends with":
              filterConditions.push(
                `leads.email ILIKE $${param}`
              );
              queryParams.push(`%${value}`);
              break;
          }

          continue;
        }

        // =====================================
        // ASSIGNED TO
        // =====================================

        if (fieldId === "assignedTo") {
          if (fieldType !== "string") {
            return res.status(400).json({
              message: "assignedTo must use fieldType string",
              statusCode: 400,
            });
          }

          if (
            condition === "is empty" ||
            condition === "is not empty"
          ) {
            filterConditions.push(
              condition === "is empty"
                ? "leads.assigned_to IS NULL"
                : "leads.assigned_to IS NOT NULL"
            );
            continue;
          }

          if (
            ![
              "is",
              "contain",
              "is not",
              "does not contain",
            ].includes(condition)
          ) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for assignedTo`,
              statusCode: 400,
            });
          }

          const values = String(value ?? "")
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean);

          if (values.length === 0) {
            return res.status(400).json({
              message: "assignedTo value is required",
              statusCode: 400,
            });
          }

          const placeholders = values.map(
            (_, index) =>
              `$${queryParams.length + index + 1}`
          );

          queryParams.push(...values);

          if (
            condition === "is" ||
            condition === "contain"
          ) {
            filterConditions.push(
              `leads.assigned_to IN (${placeholders.join(", ")})`
            );
          } else {
            filterConditions.push(
              `(leads.assigned_to IS NULL OR leads.assigned_to NOT IN (${placeholders.join(", ")}))`
            );
          }

          continue;
        }

        // =====================================
        // FOLLOW UP DATE
        // =====================================

        if (fieldId === "followUpDate") {
          if (fieldType !== "date") {
            return res.status(400).json({
              message: "followUpDate must use fieldType date",
              statusCode: 400,
            });
          }

          if (!dateConditions.includes(condition)) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for followUpDate`,
              statusCode: 400,
            });
          }

          if (condition === "is empty") {
            filterConditions.push(
              "leads.follow_up_date IS NULL"
            );
            continue;
          }

          if (condition === "is not empty") {
            filterConditions.push(
              "leads.follow_up_date IS NOT NULL"
            );
            continue;
          }

          if (
            typeof value !== "string" ||
            !isValidDate(value)
          ) {
            return res.status(400).json({
              message:
                "followUpDate must be a valid YYYY-MM-DD date",
              statusCode: 400,
            });
          }

          const param = queryParams.length + 1;

          if (condition === "is") {
            filterConditions.push(
              `leads.follow_up_date >= $${param}::date
               AND leads.follow_up_date < ($${param}::date + INTERVAL '1 day')`
            );
          }

          if (condition === "before") {
            filterConditions.push(
              `leads.follow_up_date < $${param}::date`
            );
          }

          if (condition === "after") {
            filterConditions.push(
              `leads.follow_up_date > $${param}::date`
            );
          }

          queryParams.push(value);

          continue;
        }

        // =====================================
        // CREATED BY
        // =====================================

        if (fieldId === "createdBy") {
          if (fieldType !== "string") {
            return res.status(400).json({
              message: "createdBy must use fieldType string",
              statusCode: 400,
            });
          }

          if (!["is", "is not"].includes(condition)) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for createdBy`,
              statusCode: 400,
            });
          }

          const values = String(value ?? "")
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean);

          if (values.length === 0) {
            return res.status(400).json({
              message: "createdBy value is required",
              statusCode: 400,
            });
          }

          const placeholders = values.map(
            (_, index) =>
              `$${queryParams.length + index + 1}`
          );

          queryParams.push(...values);

          filterConditions.push(
            condition === "is"
              ? `leads.user_id IN (${placeholders.join(", ")})`
              : `leads.user_id NOT IN (${placeholders.join(", ")})`
          );

          continue;
        }

        // =====================================
        // CREATED AT / UPDATED AT
        // =====================================

        if (
          fieldId === "createdAt" ||
          fieldId === "updatedAt"
        ) {
          if (fieldType !== "date") {
            return res.status(400).json({
              message: `${fieldId} must use fieldType date`,
              statusCode: 400,
            });
          }

          if (
            ![
              "is",
              "before",
              "after",
              "is empty",
              "is not empty",
            ].includes(condition)
          ) {
            return res.status(400).json({
              message: `Unsupported condition "${condition}" for ${fieldId}`,
              statusCode: 400,
            });
          }

          const column =
            fieldId === "createdAt"
              ? "leads.created_at"
              : "leads.updated_at";

          if (condition === "is empty") {
            filterConditions.push(`${column} IS NULL`);
            continue;
          }

          if (condition === "is not empty") {
            filterConditions.push(`${column} IS NOT NULL`);
            continue;
          }

          if (
            typeof value !== "string" ||
            !isValidDate(value)
          ) {
            return res.status(400).json({
              message: `${fieldId} must use YYYY-MM-DD`,
              statusCode: 400,
            });
          }

          const param = queryParams.length + 1;

          if (condition === "is") {
            filterConditions.push(
              `${column} >= $${param}::date
               AND ${column} < ($${param}::date + INTERVAL '1 day')`
            );
          }

          if (condition === "before") {
            filterConditions.push(
              `${column} < $${param}::date`
            );
          }

          if (condition === "after") {
            filterConditions.push(
              `${column} >= ($${param}::date + INTERVAL '1 day')`
            );
          }

          queryParams.push(value);

          continue;
        }

        // =====================================
        // CUSTOM FIELD
        // =====================================

        // IMPORTANT:
        // All fields not matching the standard fields above
        // are treated as custom fields.

        if (!isValidUUID(fieldId)) {
          return res.status(400).json({
            message: `Invalid custom fieldId: ${fieldId}`,
            statusCode: 400,
          });
        }

        if (
          ![
            "string",
            "number",
            "boolean",
            "date",
          ].includes(fieldType)
        ) {
          return res.status(400).json({
            message: "Invalid custom fieldType",
            statusCode: 400,
          });
        }

        // =====================================
        // CHECK CUSTOM FIELD
        // =====================================

        const fieldCheck = await pool.query(
          `
          SELECT id, type
          FROM custom_fields
          WHERE id = $1
            AND tenant_id = $2
            AND status = true
          `,
          [
            fieldId,
            currentUser.tenantId,
          ]
        );

        if (fieldCheck.rows.length === 0) {
          return res.status(400).json({
            message:
              "Custom field not found for this tenant",
            statusCode: 400,
          });
        }

        // Make sure requested type matches DB type
        if (
          fieldCheck.rows[0].type &&
          fieldCheck.rows[0].type !== fieldType
        ) {
          return res.status(400).json({
            message:
              `Custom field type mismatch. Expected "${fieldCheck.rows[0].type}" but received "${fieldType}"`,
            statusCode: 400,
          });
        }

        const fieldParam =
          queryParams.length + 1;

        queryParams.push(fieldId);

        // =====================================
        // CUSTOM STRING
        // =====================================

        if (fieldType === "string") {
          if (
            ![
              "is",
              "is not",
              "contain",
              "does not contain",
              "starts with",
              "ends with",
              "is empty",
              "is not empty",
            ].includes(condition)
          ) {
            return res.status(400).json({
              message:
                `Unsupported condition "${condition}" for custom string field`,
              statusCode: 400,
            });
          }

          if (condition === "is empty") {
            filterConditions.push(`
              NOT EXISTS (
                SELECT 1
                FROM lead_custom_field_values lcfv
                WHERE lcfv.lead_id = leads.id
                  AND lcfv.field_id = $${fieldParam}
                  AND COALESCE(lcfv.value, '') <> ''
              )
            `);

            continue;
          }

          if (condition === "is not empty") {
            filterConditions.push(`
              EXISTS (
                SELECT 1
                FROM lead_custom_field_values lcfv
                WHERE lcfv.lead_id = leads.id
                  AND lcfv.field_id = $${fieldParam}
                  AND COALESCE(lcfv.value, '') <> ''
              )
            `);

            continue;
          }

          if (value === undefined) {
            return res.status(400).json({
              message:
                "value is required for custom string field",
              statusCode: 400,
            });
          }

          const valueParam =
            queryParams.length + 1;

          let pattern = String(value);

          if (
            condition === "contain" ||
            condition === "does not contain"
          ) {
            pattern = `%${pattern}%`;
          }

          if (condition === "starts with") {
            pattern = `${pattern}%`;
          }

          if (condition === "ends with") {
            pattern = `%${pattern}`;
          }

          queryParams.push(pattern);

          if (
            condition === "is not" ||
            condition === "does not contain"
          ) {
            filterConditions.push(`
              NOT EXISTS (
                SELECT 1
                FROM lead_custom_field_values lcfv
                WHERE lcfv.lead_id = leads.id
                  AND lcfv.field_id = $${fieldParam}
                  AND lcfv.value ILIKE $${valueParam}
              )
            `);
          } else {
            filterConditions.push(`
              EXISTS (
                SELECT 1
                FROM lead_custom_field_values lcfv
                WHERE lcfv.lead_id = leads.id
                  AND lcfv.field_id = $${fieldParam}
                  AND lcfv.value ILIKE $${valueParam}
              )
            `);
          }
        }

        // =====================================
        // CUSTOM NUMBER
        // =====================================

        else if (fieldType === "number") {
          if (
            ![
              "is",
              "greater than",
              "less than",
              "is empty",
              "is not empty",
            ].includes(condition)
          ) {
            return res.status(400).json({
              message:
                `Unsupported condition "${condition}" for number field`,
              statusCode: 400,
            });
          }

          if (
            condition === "is empty" ||
            condition === "is not empty"
          ) {
            const existsSql =
              condition === "is empty"
                ? "NOT EXISTS"
                : "EXISTS";

            filterConditions.push(`
              ${existsSql} (
                SELECT 1
                FROM lead_custom_field_values lcfv
                WHERE lcfv.lead_id = leads.id
                  AND lcfv.field_id = $${fieldParam}
                  AND lcfv.value <> ''
              )
            `);

            continue;
          }

          const numberValue = Number(value);

          if (!Number.isFinite(numberValue)) {
            return res.status(400).json({
              message: "Invalid number value",
              statusCode: 400,
            });
          }

          const valueParam =
            queryParams.length + 1;

          queryParams.push(numberValue);

          let operator = "=";

          if (condition === "greater than") {
            operator = ">";
          }

          if (condition === "less than") {
            operator = "<";
          }

          filterConditions.push(`
            EXISTS (
              SELECT 1
              FROM lead_custom_field_values lcfv
              WHERE lcfv.lead_id = leads.id
                AND lcfv.field_id = $${fieldParam}
                AND lcfv.value ~ '^-?[0-9]+(\\.[0-9]+)?$'
                AND lcfv.value::numeric ${operator} $${valueParam}
            )
          `);
        }

        // =====================================
        // CUSTOM BOOLEAN
        // =====================================

        else if (fieldType === "boolean") {
          if (condition !== "is") {
            return res.status(400).json({
              message:
                "Boolean supports only is condition",
              statusCode: 400,
            });
          }

          if (
            value !== "true" &&
            value !== "false"
          ) {
            return res.status(400).json({
              message:
                "Boolean value must be true or false",
              statusCode: 400,
            });
          }

          const valueParam =
            queryParams.length + 1;

          queryParams.push(value);

          filterConditions.push(`
            EXISTS (
              SELECT 1
              FROM lead_custom_field_values lcfv
              WHERE lcfv.lead_id = leads.id
                AND lcfv.field_id = $${fieldParam}
                AND LOWER(lcfv.value) = LOWER($${valueParam})
            )
          `);
        }

        // =====================================
        // CUSTOM DATE
        // =====================================

        else if (fieldType === "date") {
          if (
            ![
              "is",
              "before",
              "after",
              "is empty",
              "is not empty",
            ].includes(condition)
          ) {
            return res.status(400).json({
              message:
                `Unsupported condition "${condition}" for date field`,
              statusCode: 400,
            });
          }

          if (
            condition === "is empty" ||
            condition === "is not empty"
          ) {
            const existsSql =
              condition === "is empty"
                ? "NOT EXISTS"
                : "EXISTS";

            filterConditions.push(`
              ${existsSql} (
                SELECT 1
                FROM lead_custom_field_values lcfv
                WHERE lcfv.lead_id = leads.id
                  AND lcfv.field_id = $${fieldParam}
                  AND lcfv.value <> ''
              )
            `);

            continue;
          }

          if (
            typeof value !== "string" ||
            !isValidDate(value)
          ) {
            return res.status(400).json({
              message:
                "Invalid custom date value",
              statusCode: 400,
            });
          }

          const valueParam =
            queryParams.length + 1;

          queryParams.push(value);

          let operator = "=";

          if (condition === "before") {
            operator = "<";
          }

          if (condition === "after") {
            operator = ">";
          }

          filterConditions.push(`
            EXISTS (
              SELECT 1
              FROM lead_custom_field_values lcfv
              WHERE lcfv.lead_id = leads.id
                AND lcfv.field_id = $${fieldParam}
                AND lcfv.value::date ${operator} $${valueParam}::date
            )
          `);
        }
      }

      // =====================================
      // ADD FILTER GROUP
      // =====================================

      if (filterConditions.length > 0) {
        whereConditions.push(
          `(${filterConditions.join(
            ` ${logic} `
          )})`
        );
      }

      const whereClause =
        whereConditions.join(" AND ");

      // =====================================
      // COUNT
      // =====================================

      const countResult =
        await pool.query(
          `
          SELECT COUNT(*) AS total
          FROM leads
          WHERE ${whereClause}
          `,
          queryParams
        );

      const totalRecords =
        Number(countResult.rows[0].total);

      // =====================================
      // FETCH LEADS
      // =====================================

      const limitParam =
        queryParams.length + 1;

      const offsetParam =
        queryParams.length + 2;

      const result =
        await pool.query(
          `
          SELECT
            id,
            tenant_id,
            user_id,
            name,
            phone,
            country_code,
            e164,
            email,
            assigned_to,
            follow_up_date,
            created_at,
            updated_at
          FROM leads
          WHERE ${whereClause}
          ORDER BY
            ${sortColumn} ${sortDirection.toUpperCase()}
            ${
              sortBy === "followUpDate"
                ? "NULLS LAST"
                : ""
            }
          LIMIT $${limitParam}
          OFFSET $${offsetParam}
          `,
          [
            ...queryParams,
            limit,
            offset,
          ]
        );

      // =====================================
      // HYDRATE CUSTOM FIELDS
      // =====================================

      const leadIds =
        result.rows.map(
          (lead) => lead.id
        );

      let customFieldsMap: Record<
        string,
        any[]
      > = {};

      if (leadIds.length > 0) {
        const customResult =
          await pool.query(
            `
            SELECT
              lcfv.lead_id,
              lcfv.field_id,
              cf.label,
              lcfv.value
            FROM lead_custom_field_values lcfv
            INNER JOIN custom_fields cf
              ON cf.id = lcfv.field_id
            WHERE lcfv.lead_id = ANY($1::uuid[])
            ORDER BY cf.label
            `,
            [leadIds]
          );

        for (const row of customResult.rows) {
          if (
            !customFieldsMap[row.lead_id]
          ) {
            customFieldsMap[row.lead_id] =
              [];
          }

          customFieldsMap[
            row.lead_id
          ].push({
            fieldId: row.field_id,
            label: row.label,
            value: row.value,
          });
        }
      }

      // =====================================
      // RESPONSE
      // =====================================

      const data =
        result.rows.map((lead) => ({
          id: lead.id,
          tenantId: lead.tenant_id,
          userId: lead.user_id,
          name: lead.name,
          phone: lead.phone,
          countryCode:
            lead.country_code,
          e164: lead.e164,
          email: lead.email,
          assignedTo:
            lead.assigned_to,
          followUpDate:
            lead.follow_up_date,
          createdAt:
            lead.created_at,
          updatedAt:
            lead.updated_at,
          customFields:
            customFieldsMap[
              lead.id
            ] || [],
        }));

      const totalPages =
        totalRecords === 0
          ? 0
          : Math.ceil(
              totalRecords / limit
            );

      return res.json({
        status: "success",
        message:
          "Leads fetched successfully",
        data,
        meta: {
          page,
          limit,
          totalRecords,
          totalPages,
        },
      });
    } catch (error: any) {
      console.error(
        "Lead query error:",
        error
      );

      return res.status(500).json({
        message:
          "Failed to fetch leads",
        statusCode: 500,
        error: error.message,
      });
    }
  }
);

export default router;