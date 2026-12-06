/**
 * Ficha cadastral da empresa (para fornecedores).
 *
 * Funções puras: montam as seções e o texto do WhatsApp a partir do cadastro e das caixas marcadas.
 * Sem imports de runtime, para o teste rodar direto (tmp-tests/company-registration-sheet.test.mjs).
 * O PDF (utils/companyRegistrationSheetPdf.ts) e o modal usam as mesmas seções, então os três batem.
 */

export type SheetSectionId = 'identification' | 'address' | 'contact' | 'responsible' | 'financial';

export type SheetFieldKey =
    | 'legalName' | 'tradeName' | 'cnpj' | 'stateRegistration' | 'municipalRegistration'
    | 'street' | 'neighborhood' | 'cityState' | 'zipCode'
    | 'phone' | 'whatsapp' | 'email' | 'billingEmail' | 'website'
    | 'responsible'
    | 'pix' | 'bankName' | 'bankAgency' | 'bankAccount' | 'accountHolder';

export type SheetSelection = Record<SheetFieldKey, boolean>;

/** Dados já achatados para a ficha. Campo vazio = não cadastrado. */
export interface RegistrationSheetData {
    legalName: string; tradeName: string; cnpj: string; stateRegistration: string; municipalRegistration: string;
    street: string; number: string; complement: string; neighborhood: string; city: string; state: string; zipCode: string;
    phone: string; whatsapp: string; email: string; billingEmail: string; website: string;
    responsible: string;
    pix: string; bankName: string; bankAgency: string; bankAccount: string; accountHolder: string;
    logo: string | null;
}

export interface SheetField { key: SheetFieldKey; label: string; value: string }
export interface SheetSection { id: SheetSectionId; title: string; emoji: string; fields: SheetField[] }

export const SHEET_SECTIONS: ReadonlyArray<{ id: SheetSectionId; title: string; emoji: string }> = [
    { id: 'identification', title: 'Identificação', emoji: '🏢' },
    { id: 'address', title: 'Endereço', emoji: '📍' },
    { id: 'contact', title: 'Contato', emoji: '📞' },
    { id: 'responsible', title: 'Responsável', emoji: '👤' },
    { id: 'financial', title: 'Dados financeiros', emoji: '💳' },
];

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim());
const joinFilled = (parts: unknown[], separator: string): string => parts.map(clean).filter(Boolean).join(separator);

/** Ordem da lista = ordem na ficha. */
export const SHEET_FIELDS: ReadonlyArray<{ key: SheetFieldKey; section: SheetSectionId; label: string; value: (d: RegistrationSheetData) => string }> = [
    { key: 'legalName', section: 'identification', label: 'Razão social', value: d => clean(d.legalName) },
    { key: 'tradeName', section: 'identification', label: 'Nome fantasia', value: d => clean(d.tradeName) },
    { key: 'cnpj', section: 'identification', label: 'CNPJ', value: d => clean(d.cnpj) },
    { key: 'stateRegistration', section: 'identification', label: 'Inscrição estadual', value: d => clean(d.stateRegistration) },
    { key: 'municipalRegistration', section: 'identification', label: 'Inscrição municipal', value: d => clean(d.municipalRegistration) },
    { key: 'street', section: 'address', label: 'Logradouro', value: d => clean(d.street) ? joinFilled([d.street, d.number, d.complement], ', ') : '' },
    { key: 'neighborhood', section: 'address', label: 'Bairro', value: d => clean(d.neighborhood) },
    { key: 'cityState', section: 'address', label: 'Cidade/UF', value: d => joinFilled([d.city, d.state], '/') },
    { key: 'zipCode', section: 'address', label: 'CEP', value: d => clean(d.zipCode) },
    { key: 'phone', section: 'contact', label: 'Telefone', value: d => clean(d.phone) },
    { key: 'whatsapp', section: 'contact', label: 'WhatsApp', value: d => clean(d.whatsapp) },
    { key: 'email', section: 'contact', label: 'E-mail', value: d => clean(d.email) },
    { key: 'billingEmail', section: 'contact', label: 'E-mail para NF', value: d => clean(d.billingEmail) },
    { key: 'website', section: 'contact', label: 'Site', value: d => clean(d.website) },
    { key: 'responsible', section: 'responsible', label: 'Nome', value: d => clean(d.responsible) },
    { key: 'pix', section: 'financial', label: 'Pix', value: d => clean(d.pix) },
    { key: 'bankName', section: 'financial', label: 'Banco', value: d => clean(d.bankName) },
    { key: 'bankAgency', section: 'financial', label: 'Agência', value: d => clean(d.bankAgency) },
    { key: 'bankAccount', section: 'financial', label: 'Conta', value: d => clean(d.bankAccount) },
    { key: 'accountHolder', section: 'financial', label: 'Titular', value: d => clean(d.accountHolder) },
];

export const FINANCIAL_FIELD_KEYS: ReadonlyArray<SheetFieldKey> = SHEET_FIELDS.filter(f => f.section === 'financial').map(f => f.key);

/** Tudo marcado, menos os dados financeiros. */
export const defaultSheetSelection = (): SheetSelection =>
    Object.fromEntries(SHEET_FIELDS.map(f => [f.key, f.section !== 'financial'])) as SheetSelection;

/** O que vai para o localStorage: nunca os dados financeiros. */
export const selectionForStorage = (selection: SheetSelection): Partial<SheetSelection> =>
    Object.fromEntries(SHEET_FIELDS.filter(f => f.section !== 'financial').map(f => [f.key, !!selection[f.key]])) as Partial<SheetSelection>;

/** Lê o que veio do localStorage. Qualquer lixo vira o padrão; financeiro sempre volta desmarcado. */
export const restoreSheetSelection = (stored: unknown): SheetSelection => {
    const selection = defaultSheetSelection();
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return selection;
    const record = stored as Record<string, unknown>;
    for (const field of SHEET_FIELDS) {
        if (field.section === 'financial') continue;
        if (typeof record[field.key] === 'boolean') selection[field.key] = record[field.key] as boolean;
    }
    return selection;
};

const digitsOnly = (value: string) => value.replace(/\D/g, '');
const normalizeEmail = (value: string) => value.replace(/\s+/g, '').toLowerCase();

/** Campo como aparece para este cadastro (caixa no modal, linha na ficha). */
export interface ResolvedSheetField { key: SheetFieldKey; section: SheetSectionId; label: string; value: string }

/**
 * Campos da ficha para este cadastro, na ordem.
 * WhatsApp igual ao telefone (só dígitos) vira uma linha só, "Telefone/WhatsApp", controlada pela caixa do telefone.
 * E-mail de NF igual ao de contato (sem maiúsculas e espaços) vira "E-mail (contato e NF)", pela caixa do e-mail.
 */
export const sheetFieldsFor = (data: RegistrationSheetData): ResolvedSheetField[] => {
    const phone = clean(data.phone);
    const whatsapp = clean(data.whatsapp);
    const email = clean(data.email);
    const billingEmail = clean(data.billingEmail);
    const samePhone = !!phone && !!whatsapp && digitsOnly(phone) !== '' && digitsOnly(phone) === digitsOnly(whatsapp);
    const sameEmail = !!email && !!billingEmail && normalizeEmail(email) === normalizeEmail(billingEmail);
    return SHEET_FIELDS
        .filter(f => !(samePhone && f.key === 'whatsapp') && !(sameEmail && f.key === 'billingEmail'))
        .map(f => ({
            key: f.key,
            section: f.section,
            label: samePhone && f.key === 'phone' ? 'Telefone/WhatsApp' : sameEmail && f.key === 'email' ? 'E-mail (contato e NF)' : f.label,
            value: f.value(data),
        }));
};

/** Valor de cada campo, marcado ou não; vazio = não cadastrado. */
export const sheetFieldValues = (data: RegistrationSheetData): Record<SheetFieldKey, string> =>
    Object.fromEntries(SHEET_FIELDS.map(f => [f.key, f.value(data)])) as Record<SheetFieldKey, string>;

/** Seções com os campos marcados e preenchidos, na ordem da ficha. Seção sem campo some. */
export const buildRegistrationSheet = (data: RegistrationSheetData, selection: SheetSelection): SheetSection[] => {
    const fields = sheetFieldsFor(data);
    return SHEET_SECTIONS.map(section => ({
        ...section,
        fields: fields
            .filter(f => f.section === section.id && selection[f.key] && f.value !== '')
            .map(f => ({ key: f.key, label: f.label, value: f.value })),
    })).filter(section => section.fields.length > 0);
};

const pad2 = (n: number) => String(n).padStart(2, '0');
export const formatSheetDate = (date: Date): string => `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;

/** Texto do WhatsApp: linhas curtas, emoji só no título de cada seção, uma linha em branco entre seções. */
export const buildRegistrationSheetText = (
    data: RegistrationSheetData,
    selection: SheetSelection,
    options: { issuedAt?: Date } = {},
): string => {
    const header = ['📄 *FICHA CADASTRAL*'];
    const tradeName = selection.tradeName ? clean(data.tradeName) : '';
    if (tradeName) header.push(`*${tradeName}*`);
    const blocks = [header.join('\n')];
    for (const section of buildRegistrationSheet(data, selection)) {
        blocks.push([`${section.emoji} *${section.title}*`, ...section.fields.map(f => `${f.label}: ${f.value}`)].join('\n'));
    }
    blocks.push(`Emitida em ${formatSheetDate(options.issuedAt ?? new Date())}`);
    return blocks.join('\n\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
};

const formatBrazilPhone = (value: string): string => {
    const digits = clean(value).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    return clean(value);
};

/** Formato mínimo do cadastro (types/company.ts) para não acoplar a função pura aos tipos do app. */
interface CompanyLike {
    name?: string; razaoSocial?: string; cnpj?: string; stateRegistration?: string; phone?: string; email?: string;
    logo?: string | null; logoUrl?: string;
    address?: { zipCode?: string; street?: string; number?: string; complement?: string; neighborhood?: string; city?: string; state?: string };
    socialMedia?: { website?: string };
    pixKey?: string; pixKeyType?: string; pixBeneficiaryName?: string; bankName?: string; bankAgency?: string; bankAccount?: string;
}
/** Campos que só existem no perfil fiscal da empresa principal (services/companyFiscalService.ts). */
interface FiscalLike { municipalRegistration?: string; contactPerson?: string; mobilePhone?: string; billingEmail?: string; website?: string }

/** company_settings + perfil fiscal principal (IM, responsável, celular, e-mail de NF). */
export const registrationDataFromCompany = (company: CompanyLike, fiscal?: FiscalLike | null): RegistrationSheetData => {
    const address = company.address || {};
    const pixKey = clean(company.pixKey);
    return {
        legalName: clean(company.razaoSocial), tradeName: clean(company.name), cnpj: clean(company.cnpj),
        stateRegistration: clean(company.stateRegistration), municipalRegistration: clean(fiscal?.municipalRegistration),
        street: clean(address.street), number: clean(address.number), complement: clean(address.complement),
        neighborhood: clean(address.neighborhood), city: clean(address.city), state: clean(address.state), zipCode: clean(address.zipCode),
        phone: formatBrazilPhone(clean(company.phone)), whatsapp: formatBrazilPhone(clean(fiscal?.mobilePhone)),
        email: clean(company.email), billingEmail: clean(fiscal?.billingEmail),
        website: clean(company.socialMedia?.website) || clean(fiscal?.website),
        responsible: clean(fiscal?.contactPerson),
        pix: pixKey ? joinFilled([company.pixKeyType, pixKey], ': ') : '',
        bankName: clean(company.bankName), bankAgency: clean(company.bankAgency), bankAccount: clean(company.bankAccount),
        accountHolder: clean(company.pixBeneficiaryName),
        logo: clean(company.logo) || clean(company.logoUrl) || null,
    };
};
