/**
 * Teste Automatizado de Contrato de Schema, Bulk Insert e Migração JSON
 * Execução: `node tests/schema-contract.test.mjs` (a partir da raiz de `kaiser-op`)
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TABLE_COLUMN_DEFAULTS,
  TABLE_COLUMN_WHITELISTS,
  TABLE_NULLABLE_COLUMNS,
  createSupabaseAdapter,
  prepareBulkRows,
} from '../js/services/supabaseAdapter.js';
import {
  CURRENT_BUNDLE_VERSION,
  migrateAgenteBundle,
  validateAndNormalizeBundle,
} from '../js/utils/sanitize.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SCHEMA_PATH = path.join(ROOT_DIR, 'sql', 'schema.sql');

const DOMAIN_TABLES = [
  'agentes',
  'agente_itens',
  'agente_ataques',
  'agente_habilidades',
  'agente_rituais',
  'usuario_itens_custom',
];

const PRIVATE_EXPORT_FIELDS = ['user_id', 'share_token', 'version', 'source_local_id'];
const FORBIDDEN_INSERT_COLS = new Set(['id', 'user_id', 'share_token', 'version', 'created_at', 'updated_at']);

/**
 * Extrai colunas e metadados (notNull, hasDefault) das tabelas de domínio em `sql/schema.sql`.
 */
function parseSchemaTables(sqlText) {
  const tables = {};
  const tableRegex = /create table if not exists public\.(\w+)\s*\(([\s\S]*?)\n\);/gi;
  let match;

  while ((match = tableRegex.exec(sqlText)) !== null) {
    const tableName = match[1];
    if (!DOMAIN_TABLES.includes(tableName)) continue;

    const body = match[2];
    const cols = {};
    const lines = body.split('\n');

    for (const rawLine of lines) {
      const line = rawLine.replace(/--.*$/, '').trim();
      if (!line) continue;
      if (/^(constraint|primary key|unique|foreign key|check|\)|or\b|and\b|references|on delete)/i.test(line)) {
        continue;
      }
      const colMatch = line.match(/^([a-z_][a-z0-9_]*)\s+(uuid|text|int|integer|numeric|boolean|jsonb|timestamptz)\b/i);
      if (!colMatch) continue;
      const colName = colMatch[1];
      const notNull = /\bnot\s+null\b/i.test(line);
      const hasDefault = /\bdefault\b/i.test(line);
      const isPkOrRequiredFk = colName === 'id' || colName === 'agente_id';
      cols[colName] = { notNull, hasDefault, isPkOrRequiredFk };
    }

    tables[tableName] = cols;
  }

  return tables;
}

/**
 * Mock estrito do PostgREST/PostgreSQL:
 * - Rejeita colunas fora do schema ou colunas controladas pelo banco;
 * - Simula a expansão de chaves do PostgREST em bulk insert (chaves ausentes viram NULL);
 * - Valida constraints NOT NULL e FKs compostas intra-agente em `agente_ataques`.
 */
function createStrictPostgrestMock(parsedSchema) {
  const store = {
    agentes: [],
    agente_itens: [],
    agente_ataques: [],
    agente_habilidades: [],
    agente_rituais: [],
  };
  const capturedBulkBatches = [];

  const from = (table) => ({
    select() {
      const filters = [];
      const q = {
        eq(col, val) {
          filters.push([col, val]);
          return q;
        },
        order() {
          return q;
        },
        maybeSingle: async () => ({
          data: store[table].find((r) => filters.every(([c, v]) => r[c] === v)) || null,
          error: null,
        }),
        single: async () => ({
          data: store[table].find((r) => filters.every(([c, v]) => r[c] === v)) || null,
          error: null,
        }),
        then(res, rej) {
          Promise.resolve({
            data: store[table].filter((r) => filters.every(([c, v]) => r[c] === v)),
            error: null,
          }).then(res, rej);
        },
      };
      return q;
    },
    delete() {
      return {
        eq: async (col, val) => {
          store[table] = store[table].filter((r) => r[col] !== val);
          return { error: null };
        },
      };
    },
    insert(payload) {
      const rows = Array.isArray(payload) ? payload : [payload];
      if (Array.isArray(payload)) {
        capturedBulkBatches.push({ table, rows });
      }

      const tableSchema = parsedSchema[table];
      const allowed = new Set([
        ...TABLE_COLUMN_WHITELISTS[table],
        ...(table === 'agentes' ? [] : ['agente_id']),
      ]);

      // União de chaves do lote (comportamento real do PostgREST)
      const allKeys = new Set();
      for (const r of rows) {
        Object.keys(r).forEach((k) => allKeys.add(k));
      }

      const makeErrorResult = (err) => ({
        select: () => ({
          single: async () => ({ data: null, error: err }),
          then: (res) => res({ data: null, error: err }),
        }),
        then: (res) => res({ data: null, error: err }),
      });

      for (const r of rows) {
        for (const k of Object.keys(r)) {
          if (FORBIDDEN_INSERT_COLS.has(k)) {
            return makeErrorResult({ code: '42501', message: `Coluna proibida no insert: ${table}.${k}` });
          }
          if (!allowed.has(k) || !tableSchema[k]) {
            return makeErrorResult({ code: 'PGRST204', message: `Coluna fora do schema: ${table}.${k}` });
          }
        }

        for (const k of allKeys) {
          const val = Object.prototype.hasOwnProperty.call(r, k) ? r[k] : null;
          if ((val === null || val === undefined) && tableSchema[k]?.notNull) {
            return makeErrorResult({
              code: '23502',
              message: `Violação NOT NULL em ${table}.${k}`,
            });
          }
        }

        if (table === 'agente_ataques') {
          for (const refCol of ['source_item_id', 'selected_ammo_id']) {
            if (r[refCol] !== null && r[refCol] !== undefined) {
              const ok = store.agente_itens.some(
                (it) => it.id === r[refCol] && it.agente_id === r.agente_id
              );
              if (!ok) {
                return makeErrorResult({
                  code: '23503',
                  message: `Violação FK composta em ${table}.${refCol}=${r[refCol]}`,
                });
              }
            }
          }
        }
      }

      const inserted = rows.map((r) => ({
        id: crypto.randomUUID(),
        ...(table === 'agentes'
          ? {
              user_id: '00000000-0000-0000-0000-000000000042',
              share_token: crypto.randomUUID(),
              version: 1,
              source_local_id: null,
            }
          : {}),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...r,
      }));
      store[table].push(...inserted);

      return {
        select: () => ({
          single: async () => ({ data: inserted[0], error: null }),
          then: (res, rej) => Promise.resolve({ data: inserted, error: null }).then(res, rej),
        }),
        then: (res, rej) => Promise.resolve({ data: inserted, error: null }).then(res, rej),
      };
    },
  });

  return { from, store, capturedBulkBatches };
}

// ============================================================================
// FIXTURES
// ============================================================================

const MINIMAL_LEGACY_FIXTURE = {
  // Sem `version`, sem `exported_at`, `descricao` em formato string legado,
  // sem campos novos (`limites_itens_manual`, `carga_max_manual`, `elemento`, `trilha`)
  agente: {
    nome: 'Agente Legado',
    classe: 'Combatente',
    nex: 5,
    atributos: { agi: 2, for: 2, int: 1, pre: 1, vig: 2 },
    descricao: 'Anotação antiga em string pura.',
  },
  habilidades: [
    { nome: 'Ataque Especial', categoria: 'Combatente' },
  ],
  itens: [
    { id: 'old-item-1', nome: 'Faca', tipo: 'arma' },
  ],
  ataques: [
    { nome: 'Faca', dano: '1d4', source_item_id: 'old-item-1', selected_ammo_id: 'id-inexistente' },
  ],
};

const COMPLEX_FIXTURE = {
  version: 'kaiser-op-v1',
  exported_at: '2026-12-21T21:17:40.041Z',
  agente: {
    id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
    user_id: '8bd15eef-2950-46bd-95e7-6ca6b1fab626',
    share_token: 'f85cace3-becc-41db-a68c-9dd90aa27905',
    version: 44,
    source_local_id: 'legacy-local-99',
    created_at: '2026-12-21T01:26:12.812291+00:00',
    updated_at: '2026-12-21T13:49:29.897879+00:00',
    campo_extra_inexistente: 'deve ser descartado',
    nome: 'Jimmy Parker',
    jogador: 'Lucas',
    origem: 'Agente de Saúde',
    classe: 'Especialista',
    trilha: 'Médico de Campo',
    nex: 35,
    atributos: { agi: 2, for: 2, int: 3, pre: 2, vig: 1 },
    deslocamento_m: 9,
    pv_atual: 41,
    pv_max_extra: 2,
    san_atual: 40,
    san_max_extra: -3,
    pe_atual: 35,
    pe_max_extra: 1,
    defesa_equip: 0,
    defesa_outros: 2,
    protecao_texto: 'Proteção leve',
    resistencias: 'Morte 10',
    proficiencias: 'Armas simples, armas táticas de fogo e proteções leves',
    pontos_prestigio: 100,
    limites_itens_manual: [4, 3, 2, 1],
    limite_credito_manual: 'Alto',
    carga_max_manual: 15,
    pericias: {
      pontaria: { treino: 10, outros: 0, atributo: 'agi' },
      medicina: { treino: 10, outros: 2 },
    },
    descricao: {
      anotacoes: 'Notas',
      aparencia: 'Alto',
      personalidade: 'Calmo',
      historico: 'Médico de campo',
      objetivo: 'Proteger a equipe',
    },
    portrait_url: '',
  },
  itens: [
    {
      id: 'a034bd99-d111-4bfc-8dcd-e7181e735552',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'Balas Curtas',
      tipo: 'municao',
      subtipo: 'Munição',
      categoria: 0,
      espacos: 1,
      equipado: true,
      melhorias: ['dum_dum', 'explosiva'],
      detalhes: {},
      descricao: 'Munição básica.',
      imagem_url: '',
      created_at: '2026-12-21T13:28:42.832148+00:00',
      extra_lixo: 123,
    },
    {
      id: '8713845d-2943-4e93-8aa4-da09426a46db',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'Mochila Militar',
      tipo: 'geral',
      subtipo: 'Item Operacional',
      categoria: 1,
      espacos: 0,
      equipado: true,
      melhorias: [],
      detalhes: { carga_bonus: 2 },
      descricao: 'Aumenta carga em +2.',
      imagem_url: '',
    },
    {
      id: 'dde86e62-e5ac-428c-971d-8288f83efed5',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'Submetralhadora',
      tipo: 'arma',
      subtipo: 'Armas Táticas - Fogo - Uma Mão',
      categoria: 1,
      espacos: 1,
      equipado: true,
      melhorias: ['mira_laser', 'calibre_grosso'],
      detalhes: {
        dano: '2d6',
        alcance: 'Curto',
        municao: 'Balas Curtas',
        pericia: 'pontaria',
        tipo_dano: 'Balístico',
        dano_extra: [{ dano: '1d6', tipo: 'Sangue' }],
        atributo_dano: 'nenhum',
        critico_margem: 19,
        critico_multiplicador: 3,
      },
      descricao: 'Arma automática.',
      imagem_url: '',
    },
  ],
  ataques: [
    {
      id: '2ecc61e2-1d36-4ce3-af92-f43d327e3241',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'Submetralhadora',
      dano: '2d6',
      critico_margem: 19,
      critico_multiplicador: 3,
      ataque_bonus: 0,
      tipo_dano: 'Balístico',
      alcance: 'Curto',
      pericia: 'pontaria',
      atributo_dano: 'nenhum',
      municao: 'Balas Curtas',
      dano_extra: [{ dano: '1d6', tipo: 'Sangue' }],
      melhorias: ['mira_laser', 'calibre_grosso'],
      source_item_id: 'dde86e62-e5ac-428c-971d-8288f83efed5',
      selected_ammo_id: 'a034bd99-d111-4bfc-8dcd-e7181e735552',
      descricao: 'Arma automática.',
      imagem_url: '',
      created_at: '2026-12-21T13:40:02.232483+00:00',
    },
    {
      nome: 'Ataque Órfão',
      dano: '1d4',
      source_item_id: '00000000-0000-0000-0000-000000000000',
      selected_ammo_id: '',
    },
  ],
  habilidades: [
    // Mix proposital: algumas sem elemento/trilha, outra com trilha, outra com elemento+afinidade
    {
      id: '1448924d-93e1-40e4-ab05-5420bfe0f15f',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'Técnica Medicinal',
      fonte: 'oficial',
      categoria: 'Origem',
      afinidade: false,
      descricao: 'Soma INT na cura.',
    },
    {
      id: 'de3179a7-7ca8-4517-9917-d2e5310cbb3f',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'NEX 10% - Paramédico',
      fonte: 'oficial',
      categoria: 'Especialista',
      trilha: 'Médico de Campo',
      afinidade: false,
      descricao: 'Cura 2d10 PV.',
    },
    {
      nome: 'Sangue de Ferro',
      fonte: 'oficial',
      categoria: 'Paranormal',
      elemento: 'Sangue',
      afinidade: true,
      descricao: '+2 PV por 5% NEX.',
      coluna_invalida: true,
    },
  ],
  rituais: [
    {
      id: 'b91297d0-ef7c-4e2a-b901-342330ed6afe',
      agente_id: 'c547750b-443a-481f-8ed7-7d3adc5ffafc',
      nome: 'Cinerária',
      elemento: 'Medo',
      circulo: 1,
      execucao: 'Padrão',
      alcance: 'Curto',
      area: 'nuvem de 6m de raio',
      duracao: 'cena',
      descricao: 'Névoa paranormal.',
    },
  ],
};

// ============================================================================
// RUNNER
// ============================================================================

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(`    ${err?.stack || err}`);
  }
}

const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
const parsedSchema = parseSchemaTables(schemaSql);

console.log('\n[kaiser-op] Suíte de Contrato de Schema, Bulk Insert e Migração JSON\n');

await test('1. Auditoria sql/schema.sql: todas as colunas NOT NULL (exceto PK/FK) possuem DEFAULT explícito e batem com whitelists/defaults', () => {
  for (const table of DOMAIN_TABLES) {
    const schemaCols = parsedSchema[table];
    assert.ok(schemaCols, `Tabela "${table}" não encontrada em sql/schema.sql`);

    for (const [colName, meta] of Object.entries(schemaCols)) {
      if (meta.notNull && !meta.isPkOrRequiredFk) {
        assert.ok(
          meta.hasDefault,
          `Coluna NOT NULL sem DEFAULT em sql/schema.sql: ${table}.${colName}`
        );
      }
    }

    const whitelist = TABLE_COLUMN_WHITELISTS[table];
    const defaults = TABLE_COLUMN_DEFAULTS[table];
    assert.ok(whitelist, `Whitelist ausente para ${table}`);
    assert.ok(defaults, `Defaults ausentes para ${table}`);

    for (const col of whitelist) {
      assert.ok(schemaCols[col], `Coluna na whitelist não existe no schema.sql: ${table}.${col}`);
      assert.ok(
        Object.prototype.hasOwnProperty.call(defaults, col),
        `Coluna na whitelist sem default em TABLE_COLUMN_DEFAULTS: ${table}.${col}`
      );
      const isNullable = (TABLE_NULLABLE_COLUMNS[table] || []).includes(col);
      if (schemaCols[col].notNull) {
        assert.ok(
          !isNullable && defaults[col] !== null && defaults[col] !== undefined,
          `Coluna NOT NULL marcada como nullable ou com default null em ${table}.${col}`
        );
      }
    }
  }
});

await test('2. prepareBulkRows: gera chaves 100% homogêneas, preenche NOT NULL ausentes/null e remove colunas fora da whitelist', () => {
  const heterogeneousHabs = [
    { nome: 'Hab A', coluna_fantasma: 'lixo', user_id: 'hack', trilha: undefined, elemento: null },
    { nome: 'Hab B', trilha: 'Médico de Campo', afinidade: true },
    { nome: 'Hab C', elemento: 'Sangue', descricao: null, id: 'old-id', agente_id: 'old-ag' },
  ];

  const rows = prepareBulkRows('agente_habilidades', heterogeneousHabs, {
    agenteId: '11111111-1111-4111-8111-111111111111',
  });

  assert.equal(rows.length, 3);
  const expectedKeys = Object.keys(rows[0]).sort();

  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), expectedKeys, 'Chaves heterogêneas no lote!');
    assert.equal('coluna_fantasma' in row, false);
    assert.equal('user_id' in row, false);
    assert.equal('id' in row, false);
    assert.equal(row.agente_id, '11111111-1111-4111-8111-111111111111');
    for (const col of TABLE_COLUMN_WHITELISTS.agente_habilidades) {
      assert.notEqual(row[col], null, `Coluna NOT NULL recebeu null: ${col}`);
      assert.notEqual(row[col], undefined, `Coluna NOT NULL recebeu undefined: ${col}`);
    }
  }
  assert.equal(rows[0].trilha, '');
  assert.equal(rows[0].elemento, '');
  assert.equal(rows[1].trilha, 'Médico de Campo');
  assert.equal(rows[2].elemento, 'Sangue');
});

await test('3. Fixture mínima/legada: migrateAgenteBundle + importAgenteBundle no Supabase mock estrito', async () => {
  const migrated = migrateAgenteBundle(MINIMAL_LEGACY_FIXTURE);
  assert.equal(migrated.version, CURRENT_BUNDLE_VERSION);
  assert.equal(migrated.agente.descricao.anotacoes, 'Anotação antiga em string pura.');
  assert.equal(migrated.habilidades[0].trilha, '');
  assert.equal(migrated.habilidades[0].elemento, '');

  const mock = createStrictPostgrestMock(parsedSchema);
  const adapter = createSupabaseAdapter(mock);
  const created = await adapter.importAgenteBundle(MINIMAL_LEGACY_FIXTURE);

  assert.equal(created.nome, 'Agente Legado');
  assert.equal(mock.store.agente_itens.length, 1);
  assert.equal(mock.store.agente_ataques.length, 1);
  assert.equal(mock.store.agente_ataques[0].source_item_id, mock.store.agente_itens[0].id);
  assert.equal(mock.store.agente_ataques[0].selected_ammo_id, null);
  assert.equal(mock.store.agente_habilidades.length, 1);
});

await test('4. Fixture completa/complexa: importAgenteBundle valida homogeneidade de todos os bulk inserts, FKs compostas e overrides', async () => {
  const mock = createStrictPostgrestMock(parsedSchema);
  const adapter = createSupabaseAdapter(mock);
  const created = await adapter.importAgenteBundle(COMPLEX_FIXTURE);

  assert.equal(created.nome, 'Jimmy Parker');
  assert.notEqual(created.id, COMPLEX_FIXTURE.agente.id);
  assert.notEqual(created.user_id, COMPLEX_FIXTURE.agente.user_id);
  assert.notEqual(created.share_token, COMPLEX_FIXTURE.agente.share_token);
  assert.deepEqual(created.limites_itens_manual, [4, 3, 2, 1]);
  assert.equal(created.limite_credito_manual, 'Alto');
  assert.equal(created.carga_max_manual, 15);
  assert.equal('campo_extra_inexistente' in created, false);

  // Todos os bulk inserts capturados devem ter 100% das chaves idênticas
  assert.ok(mock.capturedBulkBatches.length >= 4);
  for (const batch of mock.capturedBulkBatches) {
    const baseKeys = Object.keys(batch.rows[0]).sort();
    for (const r of batch.rows) {
      assert.deepEqual(
        Object.keys(r).sort(),
        baseKeys,
        `Bulk insert heterogêneo detectado em ${batch.table}`
      );
    }
  }

  // Verifica remapeamento de arma e munição + órfão para null
  const sub = mock.store.agente_ataques.find((a) => a.nome === 'Submetralhadora');
  const orfao = mock.store.agente_ataques.find((a) => a.nome === 'Ataque Órfão');
  const itemArma = mock.store.agente_itens.find((i) => i.nome === 'Submetralhadora');
  const itemAmmo = mock.store.agente_itens.find((i) => i.nome === 'Balas Curtas');
  const mochila = mock.store.agente_itens.find((i) => i.nome === 'Mochila Militar');

  assert.equal(sub.source_item_id, itemArma.id);
  assert.equal(sub.selected_ammo_id, itemAmmo.id);
  assert.equal(orfao.source_item_id, null);
  assert.equal(orfao.selected_ammo_id, null);
  assert.equal(mochila.detalhes.carga_bonus, 2);
});

await test('5. Round-trip export -> migrate -> import: omite campos privados e mantém integridade completa', async () => {
  const mock = createStrictPostgrestMock(parsedSchema);
  const adapter = createSupabaseAdapter(mock);

  const first = await adapter.importAgenteBundle(COMPLEX_FIXTURE);
  const exported = await adapter.exportAgenteBundle(first.id);

  for (const field of PRIVATE_EXPORT_FIELDS) {
    assert.equal(
      field in exported.agente,
      false,
      `Campo privado "${field}" vazou no JSON exportado`
    );
  }

  const migrated = migrateAgenteBundle(exported);
  const normalized = validateAndNormalizeBundle(migrated);
  assert.equal(normalized.agente.nome, 'Jimmy Parker');
  assert.equal(normalized.habilidades.length, 3);
  assert.equal(normalized.itens.length, 3);
  assert.equal(normalized.ataques.length, 2);
  assert.equal(normalized.rituais.length, 1);

  const second = await adapter.importAgenteBundle(exported);
  assert.notEqual(second.id, first.id);

  const secondAtaques = mock.store.agente_ataques.filter((a) => a.agente_id === second.id);
  const secondItens = mock.store.agente_itens.filter((i) => i.agente_id === second.id);
  const secondSub = secondAtaques.find((a) => a.nome === 'Submetralhadora');

  assert.ok(secondItens.some((i) => i.id === secondSub.source_item_id));
  assert.ok(secondItens.some((i) => i.id === secondSub.selected_ammo_id));
});

console.log(`\nResultado: ${passed} passou(aram), ${failed} falhou(aram).\n`);
if (failed > 0) {
  process.exit(1);
}
