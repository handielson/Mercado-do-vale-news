import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, Instagram, Loader2, MessageCircle, Plus, RefreshCw, Search, Send, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { vpsClient } from '../../../../services/vpsClient';
import { catalogService } from '../../../../services/catalogService';
import type { CatalogProduct } from '../../../../types/catalog';
import { buildCatalogStoryItems, getStatusProductImage, groupStatusProductsByVariation } from '../../../../services/whatsappStatusCampaignHelper.js';
import { toBrowserSafeMediaUrl } from '../../../../utils/media-url';
import { whatsappStatusCampaignService, type WhatsAppStatusCampaign } from '../../../../services/whatsappStatusCampaignService';
import {
  socialStoryScheduleService,
  type SocialStoryDestination,
  type SocialStoryDraftItem,
  type SocialStorySchedule,
  type PhonePriceListBrand,
  type PhonePriceListBrandMode,
  type PhonePriceListMode,
  type PhonePriceListLayout,
  type PhonePriceListPreview,
} from '../../../../services/socialStoryScheduleService';
import { prepareSocialStoryScheduleDates } from '../../../../services/socialStoryScheduleTime.js';
import MultiDateCalendar from './MultiDateCalendar';

function defaultDateTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setSeconds(0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function todayDateKey() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function statusLabel(status: string) {
  return ({
    pending_approval: 'Aguardando aprovação', approved: 'Aprovado', processing: 'Publicando',
    completed: 'Concluído', partial: 'Concluído parcialmente', failed: 'Falhou', cancelled: 'Cancelado',
  } as Record<string, string>)[status] || status;
}

function destinationSelectionKey(destinations: SocialStoryDestination[]) {
  return [...destinations].sort().join('+');
}

function scheduleSummary(schedule: SocialStorySchedule) {
  const dates = [...new Set(schedule.items.map((item) => new Date(item.scheduled_at).toLocaleDateString('pt-BR')))];
  if (dates.length <= 1) {
    return `${new Date(schedule.scheduled_at).toLocaleString('pt-BR')} · ${schedule.items.length} Stories`;
  }
  return `${dates[0]} a ${dates[dates.length - 1]} · ${dates.length} dias · ${schedule.items.length} Stories`;
}

async function uploadStoryFile(file: File): Promise<SocialStoryDraftItem> {
  const isVideo = file.type.startsWith('video/');
  const extension = file.name.split('.').pop()?.toLowerCase() || (isVideo ? 'mp4' : 'jpg');
  const safeName = `story-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extension}`;
  const renamed = new File([file], safeName, { type: file.type });
  const form = new FormData();
  form.append('file', renamed);
  const upload = await vpsClient.upload<{ uploadId: string; url: string }>(
    `/synology/upload?folder=${isVideo ? 'videos' : 'imagens'}`, form,
  );
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const progress = await vpsClient.get<{ status: string; error?: string }>(`/synology/upload-status?id=${encodeURIComponent(upload.uploadId)}`);
    if (progress.status === 'success') return { mediaType: isVideo ? 'video' : 'image', mediaUrl: upload.url, label: file.name };
    if (progress.status === 'error') throw new Error(progress.error || 'Falha no upload');
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error('O upload não foi confirmado dentro do tempo esperado');
}

interface SocialStorySchedulerPanelProps {
  defaultDestinations?: SocialStoryDestination[];
  purpose?: 'schedule' | 'tables';
}

export default function SocialStorySchedulerPanel({ defaultDestinations = ['instagram'], purpose = 'schedule' }: SocialStorySchedulerPanelProps) {
  const isTables = purpose === 'tables';
  const [showTableSchedule, setShowTableSchedule] = useState(false);
  const [mode, setMode] = useState<'catalog' | 'standalone' | 'whatsapp_campaign' | 'phone_price_list'>(isTables ? 'phone_price_list' : 'catalog');
  const [phoneBrands, setPhoneBrands] = useState<PhonePriceListBrand[]>([]);
  const [phoneBrandMode, setPhoneBrandMode] = useState<PhonePriceListBrandMode>('all');
  const [availablePhoneBrands, setAvailablePhoneBrands] = useState<PhonePriceListBrand[]>([]);
  const [phonePriceMode, setPhonePriceMode] = useState<PhonePriceListMode>('cash');
  const [phoneLayout, setPhoneLayout] = useState<PhonePriceListLayout>('cards');
  const [phonePreview, setPhonePreview] = useState<PhonePriceListPreview | null>(null);
  const previewRequestRef = useRef(0);
  const [title, setTitle] = useState(isTables ? 'Tabela de celulares' : 'Stories de produtos');
  const [scheduledAt, setScheduledAt] = useState(defaultDateTime);
  const [selectedDates, setSelectedDates] = useState<string[]>(() => [defaultDateTime().slice(0, 10)]);
  const [destinations, setDestinations] = useState<SocialStoryDestination[]>(() => [...defaultDestinations]);
  const [campaigns, setCampaigns] = useState<WhatsAppStatusCampaign[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [includePrice, setIncludePrice] = useState(true);
  const [catalogSource, setCatalogSource] = useState<'category' | 'product'>('category');
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [categoryId, setCategoryId] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [selectedCatalogProducts, setSelectedCatalogProducts] = useState<CatalogProduct[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [pendingProductId, setPendingProductId] = useState('');
  const [dailyLimit, setDailyLimit] = useState(3);
  const [fullCategory, setFullCategory] = useState(true);
  const [productIntervalMinutes, setProductIntervalMinutes] = useState(30);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [items, setItems] = useState<SocialStoryDraftItem[]>([]);
  const [url, setUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [schedules, setSchedules] = useState<SocialStorySchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const unavailableMediaRef = useRef(new Set<string>());

  const load = async () => {
    setLoading(true);
    try {
      const [campaignRows, scheduleRows, categoryRows] = await Promise.all([
        whatsappStatusCampaignService.list(), socialStoryScheduleService.list(), catalogService.getCategoriesWithNames(),
      ]);
      setCampaigns(campaignRows);
      setSchedules(scheduleRows);
      setCategories(categoryRows);
      setCampaignId((current) => current || campaignRows[0]?.id || '');
      setCategoryId((current) => current || categoryRows[0]?.id || '');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao carregar agendamentos');
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => () => { previewRequestRef.current += 1; }, []);

  const changeMode = (nextMode: typeof mode) => {
    previewRequestRef.current += 1;
    setMode(nextMode);
    setItems([]);
    setPhonePreview(null);
    unavailableMediaRef.current.clear();
    setTitle(nextMode === 'phone_price_list' ? 'Tabela de celulares' : nextMode === 'standalone' ? 'Story avulso' : 'Stories de produtos');
  };

  const previewPhonePriceList = async () => {
    if (busy || (phoneBrandMode === 'selected' && !phoneBrands.length)) return;
    const requestId = ++previewRequestRef.current;
    setBusy(true);
    setItems([]);
    setPhonePreview(null);
    try {
      const preview = await socialStoryScheduleService.previewPhonePriceList(phoneBrands, phonePriceMode, phoneLayout, phoneBrandMode);
      if (requestId !== previewRequestRef.current) return;
      unavailableMediaRef.current.clear();
      setItems(preview.items);
      setPhonePreview(preview);
      setAvailablePhoneBrands(preview.availableBrands || []);
      if (!preview.items.length) toast.info('Nenhum celular disponível para as marcas selecionadas.');
      else toast.success(`${preview.items.length} arte(s) gerada(s) com ${preview.productCount} configuração(ões).`);
    } catch (error) {
      if (requestId === previewRequestRef.current) toast.error(error instanceof Error ? error.message : 'Falha ao gerar tabela de celulares');
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (mode !== 'phone_price_list' || (phoneBrandMode === 'selected' && !phoneBrands.length)) return;
    const timer = window.setTimeout(() => { void previewPhonePriceList(); }, 400);
    return () => window.clearTimeout(timer);
  // The selected brands are the source of this automatic preview.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, phoneBrands, phoneBrandMode, phonePriceMode, phoneLayout]);

  useEffect(() => {
    if (mode !== 'catalog') return;
    let mounted = true;
    const timer = window.setTimeout(() => {
      setCatalogLoading(true);
      const filters = catalogSource === 'category'
        ? { categories: categoryId ? [categoryId] : [], inStockOnly: true }
        : { search: productSearch.trim() || undefined, inStockOnly: true };
      catalogService.getProducts(filters, 1, catalogSource === 'category' ? 80 : 50, true)
        .then((result) => { if (mounted) setCatalogProducts(result.products); })
        .catch(() => { if (mounted) toast.error('Erro ao carregar produtos do catálogo'); })
        .finally(() => { if (mounted) setCatalogLoading(false); });
    }, catalogSource === 'product' && productSearch.trim() ? 250 : 0);
    return () => { mounted = false; window.clearTimeout(timer); };
  }, [mode, catalogSource, categoryId, productSearch]);

  const selectableCatalogProducts = useMemo(() => (
    (groupStatusProductsByVariation(catalogProducts) as CatalogProduct[])
      .filter((product) => Boolean(getStatusProductImage(product, includePrice)))
  ), [catalogProducts, includePrice]);

  const expectedDeliveries = useMemo(() => items.length * destinations.length * selectedDates.length, [items.length, destinations.length, selectedDates.length]);

  const selectedDestinationKey = destinationSelectionKey(destinations);

  const previewCampaign = async () => {
    if (!campaignId) return;
    const requestId = ++previewRequestRef.current;
    setBusy(true);
    try {
      const preview = await socialStoryScheduleService.previewWhatsApp(campaignId, includePrice);
      if (requestId !== previewRequestRef.current) return;
      setItems(preview);
      const campaign = campaigns.find((row) => row.id === campaignId);
      if (campaign) setTitle(`Stories - ${campaign.title}`);
      toast.success(`${preview.length} mídias importadas na ordem do Status`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao importar campanha');
    } finally { setBusy(false); }
  };

  const addCatalogProduct = () => {
    const product = selectableCatalogProducts.find((item) => item.id === pendingProductId);
    if (!product) return toast.error('Escolha um produto para adicionar');
    if (selectedCatalogProducts.some((item) => item.id === product.id)) return toast.info('Produto já selecionado');
    if (selectedCatalogProducts.length >= 10) return toast.error('Limite de 10 produtos por programação');
    setSelectedCatalogProducts((current) => [...current, product]);
    setPendingProductId('');
    setItems([]);
  };

  const previewCatalog = () => {
    const sourceProducts = catalogSource === 'category' ? catalogProducts : selectedCatalogProducts;
    const storyItems = buildCatalogStoryItems(sourceProducts, {
      includePrice,
      dailyLimit: catalogSource === 'category' && fullCategory ? 0 : (catalogSource === 'category' ? dailyLimit : Math.max(1, selectedCatalogProducts.length)),
      productIntervalSeconds: productIntervalMinutes * 60,
    }) as SocialStoryDraftItem[];
    if (!storyItems.length) {
      return toast.error(includePrice
        ? 'Nenhum produto com estoque e arte de preço foi encontrado'
        : 'Nenhum produto com estoque e imagem sem preço foi encontrado');
    }
    unavailableMediaRef.current.clear();
    setItems(storyItems);
    const categoryName = categories.find((category) => category.id === categoryId)?.name;
    setTitle(catalogSource === 'category' && categoryName ? `Stories - ${categoryName}` : 'Stories de produtos');
    toast.success(`${storyItems.length} mídia(s) carregada(s) diretamente do catálogo`);
  };

  const removeUnavailableMedia = (item: SocialStoryDraftItem) => {
    const mediaUrl = String(item.mediaUrl || '');
    if (!mediaUrl || unavailableMediaRef.current.has(mediaUrl)) return;
    unavailableMediaRef.current.add(mediaUrl);
    setItems((current) => current.filter((candidate) => candidate.mediaUrl !== mediaUrl));
    toast.warning(`${item.label || 'Mídia'} está indisponível e foi removida da programação.`);
  };

  const addUrl = () => {
    const mediaUrl = url.trim();
    if (!/^https:\/\//i.test(mediaUrl)) return toast.error('Informe uma URL pública HTTPS');
    const mediaType = /\.(mp4|mov|webm)(?:\?|$)/i.test(mediaUrl) ? 'video' : 'image';
    setItems((current) => [...current, { mediaType, mediaUrl, caption: caption.trim(), label: `Mídia ${current.length + 1}` }]);
    setUrl('');
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const requestId = ++previewRequestRef.current;
    setBusy(true);
    try {
      const uploaded: SocialStoryDraftItem[] = [];
      for (const file of Array.from(files)) uploaded.push({ ...(await uploadStoryFile(file)), caption: caption.trim() });
      if (requestId !== previewRequestRef.current) return;
      setItems((current) => [...current, ...uploaded]);
      toast.success(`${uploaded.length} mídia(s) enviada(s)`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha no upload');
    } finally { setBusy(false); }
  };

  const schedule = async () => {
    if (!title.trim() || !scheduledAt || !selectedDates.length || !destinations.length || (mode !== 'phone_price_list' && !items.length)) {
      return toast.error('Preencha título, dias, horário, canal e ao menos uma mídia');
    }
    if (mode !== 'phone_price_list' && items.some((item) => !/^https:\/\//i.test(String(item.mediaUrl || '')))) {
      return toast.error('Há mídias sem URL HTTPS pública. Recarregue as mídias do catálogo antes de agendar.');
    }
    const time = scheduledAt.slice(11, 16) || '08:00';
    const schedulePlan = prepareSocialStoryScheduleDates(selectedDates, time);
    if (schedulePlan.invalid) {
      return toast.error('Há um dia ou horário inválido na programação. Revise a seleção antes de agendar.');
    }
    if (schedulePlan.past?.instant) {
      return toast.error(`O horário ${schedulePlan.past.instant.toLocaleString('pt-BR')} já passou. Escolha um dia e horário futuros.`);
    }
    setBusy(true);
    try {
      const currentItems = mode === 'phone_price_list'
        ? (await socialStoryScheduleService.previewPhonePriceList(phoneBrands, phonePriceMode, phoneLayout, phoneBrandMode)).items
        : items;
      if (!currentItems.length) throw new Error('Nenhum celular disponível para as marcas selecionadas.');
      const scheduledDates = schedulePlan.entries.flatMap(({ instant }) => instant ? [instant.toISOString()] : []);
      const result = await socialStoryScheduleService.create({
        title: title.trim(),
        sourceType: mode === 'whatsapp_campaign' ? 'whatsapp_campaign' : 'standalone', sourceId: mode === 'whatsapp_campaign' ? campaignId : null,
        scheduledAt: scheduledDates[0], scheduledDates, destinations,
        includePrice: mode === 'whatsapp_campaign' ? includePrice : undefined,
        items: mode !== 'whatsapp_campaign' ? currentItems : undefined,
        phonePriceList: mode === 'phone_price_list' ? { brandMode: phoneBrandMode, brands: phoneBrands, priceMode: phonePriceMode, layout: phoneLayout } : undefined,
      });
      toast.success(`1 aprovação criada para ${result.dayCount} dia(s), com ${result.itemCount} Stories.`);
      setItems([]);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao criar agendamento');
    } finally { setBusy(false); }
  };

  const [verifying, setVerifying] = useState<string | null>(null);
  const [expandedProblems, setExpandedProblems] = useState<Record<string, boolean>>({}); // story-layout-v1
  const verifyDelivery = async (deliveryId: string) => {
    setVerifying(deliveryId);
    try {
      const result = await socialStoryScheduleService.verifyDelivery(deliveryId);
      (result.state === 'published' || result.state === 'retried' ? toast.success : toast.info)(result.message);
      await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Não foi possível conferir no WhatsApp'); }
    finally { setVerifying(null); }
  };

  const cancel = async (id: string) => {
    if (!window.confirm('Cancelar as publicações ainda pendentes deste agendamento?')) return;
    try { await socialStoryScheduleService.cancel(id); await load(); toast.success('Agendamento cancelado'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Não foi possível cancelar'); }
  };

  const schedulingControls = <>
          <div className="grid md:grid-cols-2 gap-3">
            <label className="text-xs font-bold text-slate-600">Título
              <input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-bold text-slate-600">Horário
              <input type="time" value={scheduledAt.slice(11, 16)} onChange={(event) => setScheduledAt(`${scheduledAt.slice(0, 10)}T${event.target.value}`)} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
            </label>
          </div>

          <MultiDateCalendar value={selectedDates} onChange={setSelectedDates} minDate={todayDateKey()} maxSelected={30} label="Abra o calendário e escolha os dias" />

          <div className="rounded-xl border border-slate-200 p-4">
            <p className="text-sm font-black text-slate-800">Onde publicar?</p>
            <p className="mt-1 text-xs text-slate-500">Escolha uma opção. O canal selecionado vale para todos os dias deste lote.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <button type="button" aria-pressed={selectedDestinationKey === 'whatsapp'} onClick={() => setDestinations(['whatsapp'])} className={`rounded-xl border px-3 py-3 text-left transition-colors ${selectedDestinationKey === 'whatsapp' ? 'border-emerald-400 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-100' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
                <span className="flex items-center gap-2 text-sm font-black"><MessageCircle className="h-4 w-4" /> Somente WhatsApp {selectedDestinationKey === 'whatsapp' && <Check className="ml-auto h-4 w-4" />}</span>
              </button>
              <button type="button" aria-pressed={selectedDestinationKey === 'instagram'} onClick={() => setDestinations(['instagram'])} className={`rounded-xl border px-3 py-3 text-left transition-colors ${selectedDestinationKey === 'instagram' ? 'border-pink-400 bg-pink-50 text-pink-800 ring-2 ring-pink-100' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
                <span className="flex items-center gap-2 text-sm font-black"><Instagram className="h-4 w-4" /> Somente Instagram {selectedDestinationKey === 'instagram' && <Check className="ml-auto h-4 w-4" />}</span>
              </button>
              <button type="button" aria-pressed={selectedDestinationKey === 'instagram+whatsapp'} onClick={() => setDestinations(['whatsapp', 'instagram'])} className={`rounded-xl border px-3 py-3 text-left transition-colors ${selectedDestinationKey === 'instagram+whatsapp' ? 'border-violet-400 bg-violet-50 text-violet-800 ring-2 ring-violet-100' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
                <span className="flex items-center gap-2 text-sm font-black"><MessageCircle className="h-4 w-4" /><Instagram className="h-4 w-4" /> WhatsApp + Instagram {selectedDestinationKey === 'instagram+whatsapp' && <Check className="ml-auto h-4 w-4" />}</span>
              </button>
            </div>
          </div>
  </>;

  return (
    <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><CalendarClock className="w-5 h-5 text-violet-600" /> {isTables ? 'Gerador de tabelas' : 'Agendamento de Stories'}</h2>
          <p className="text-sm text-slate-500 mt-1">{isTables ? 'Escolha os fabricantes e o tipo de tabela. Confira a prévia e abra a arte para baixar.' : 'Escolha a mídia, os dias e se o lote será enviado ao WhatsApp, Instagram ou aos dois.'}</p>
        </div>
        <button type="button" disabled={isTables && (busy || (phoneBrandMode === 'selected' && !phoneBrands.length))} onClick={() => void (isTables ? previewPhonePriceList() : load())} className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 p-2 text-xs font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50" title={isTables ? 'Atualizar tabelas com os preços e o estoque atuais' : 'Atualizar'}><RefreshCw className={`w-4 h-4 ${(isTables ? busy : loading) ? 'animate-spin' : ''}`} />{isTables && <span className="hidden sm:inline">Atualizar tabelas</span>}</button>
      </div>

      {/* story-layout-v1: minmax(0,…) impede a lista de agendamentos (erros longos) de espremer o formulário */}
      <div className={`p-5 grid gap-6 ${isTables ? '' : 'xl:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)]'}`}>
        <div className="min-w-0 space-y-4">
          {!isTables && <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
            <button disabled={busy} onClick={() => changeMode('catalog')} className={`py-2 rounded-lg text-xs sm:text-sm font-bold disabled:opacity-50 ${mode === 'catalog' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>Catálogo</button>
            <button disabled={busy} onClick={() => changeMode('phone_price_list')} className={`py-2 rounded-lg text-xs sm:text-sm font-bold disabled:opacity-50 ${mode === 'phone_price_list' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>Tabela de celulares</button>
            <button disabled={busy} onClick={() => changeMode('standalone')} className={`py-2 rounded-lg text-xs sm:text-sm font-bold disabled:opacity-50 ${mode === 'standalone' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>Mídia avulsa</button>
            <button disabled={busy} onClick={() => changeMode('whatsapp_campaign')} className={`py-2 rounded-lg text-xs sm:text-sm font-bold disabled:opacity-50 ${mode === 'whatsapp_campaign' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>Importar do WhatsApp</button>
          </div>}

          {!isTables && schedulingControls}

          {mode === 'phone_price_list' ? (
            <div className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
              <p className="text-sm font-black text-slate-800">Tabela de smartphones por marca</p>
              <label className="block text-xs font-bold text-slate-600">Formato da arte
                <select disabled={busy} value={phoneLayout} onChange={(event) => {
                  previewRequestRef.current += 1;
                  const layout = event.target.value as PhonePriceListLayout;
                  setPhoneLayout(layout);
                  if (layout === 'cards') setPhonePriceMode('cash');
                  setItems([]);
                  setPhonePreview(null);
                }} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50">
                  <option value="cards">Com imagens dos celulares</option>
                  <option value="list">Lista de modelos e preços</option>
                </select>
              </label>
              <p className="text-xs text-slate-600">{phoneLayout === 'cards'
                ? 'Formato original com fotos, modelo, memória e preço à vista no Pix. Até 6 celulares por arte em 1080 × 1920.'
                : 'Lista com modelo e memória, logo e WhatsApp da loja. Até 14 configurações por arte em 1080 × 1920; listas maiores continuam na próxima página.'}</p>
              <label className="block text-xs font-bold text-slate-600">Tipo de tabela
                <select disabled={busy || phoneLayout === 'cards'} value={phonePriceMode} onChange={(event) => {
                  previewRequestRef.current += 1;
                  setPhonePriceMode(event.target.value as PhonePriceListMode);
                  setItems([]);
                  setPhonePreview(null);
                }} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50">
                  <option value="none">Sem preço</option>
                  <option value="cash">Preço à vista no Pix</option>
                  <option value="card">Preço no cartão</option>
                </select>
              </label>
              {phonePriceMode === 'card' && <p className="text-xs text-slate-600">Parcelas e valor total calculados com as taxas presenciais cadastradas, em até 12x.</p>}
              <label className="block text-xs font-bold text-slate-600">Marcas
                <select disabled={busy} value={phoneBrandMode} onChange={(event) => {
                  previewRequestRef.current += 1;
                  setPhoneBrandMode(event.target.value as PhonePriceListBrandMode);
                  if (!phoneBrands.length) setPhoneBrands(availablePhoneBrands);
                  setItems([]);
                  setPhonePreview(null);
                }} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50">
                  <option value="all">Todas as marcas (automático)</option>
                  <option value="selected">Marcas específicas</option>
                </select>
              </label>
              {phoneBrandMode === 'all' && <p className="text-xs text-slate-600">Inclui automaticamente novas marcas com celulares disponíveis, também nas próximas datas agendadas.</p>}
              {phoneBrandMode === 'selected' && <div className="flex flex-wrap gap-2">
                {[...new Set([...availablePhoneBrands, ...phoneBrands])].map((brand) => (
                  <button key={brand} type="button" disabled={busy} aria-pressed={phoneBrands.includes(brand)} onClick={() => {
                    previewRequestRef.current += 1;
                    setPhoneBrands((current) => current.includes(brand) ? current.filter((item) => item !== brand) : [...current, brand]);
                    setItems([]);
                    setPhonePreview(null);
                  }} className={`rounded-lg border px-4 py-2 text-sm font-bold disabled:opacity-50 ${phoneBrands.includes(brand) ? 'border-violet-400 bg-violet-100 text-violet-800' : 'border-slate-200 bg-white text-slate-500'}`}>{brand}</button>
                ))}
              </div>}
              {phoneBrandMode === 'selected' && !phoneBrands.length && <p className="text-xs text-amber-800">Selecione ao menos uma marca.</p>}
              <p className="text-xs text-slate-600">A prévia usa os preços e o estoque atuais. Em cada horário agendado, a tabela será gerada novamente antes do envio ao Instagram e ao WhatsApp, respeitando as marcas, o formato e o tipo de preço escolhidos. Aparelhos ocultos ou sem estoque ficam de fora; a quantidade de páginas pode mudar.</p>
              {busy && <p className="flex items-center gap-2 text-xs font-bold text-violet-700"><Loader2 className="h-4 w-4 animate-spin" /> Atualizando lista automaticamente...</p>}
              {phonePreview && <div className="space-y-1 text-xs text-slate-600" role="status">
                <p>{phonePreview.productCount} configuração(ões) · {items.length} arte(s) · Gerado em {new Date(phonePreview.generatedAt).toLocaleString('pt-BR')}</p>
                {phonePreview.warnings.map((warning, index) => <p key={index} className="text-amber-800">{warning}</p>)}
              </div>}
            </div>
          ) : mode === 'catalog' ? (
            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                <button type="button" onClick={() => { setCatalogSource('category'); setItems([]); }} className={`rounded-lg py-2 text-sm font-bold ${catalogSource === 'category' ? 'bg-white text-emerald-700 shadow' : 'text-slate-500'}`}>Categoria</button>
                <button type="button" onClick={() => { setCatalogSource('product'); setItems([]); }} className={`rounded-lg py-2 text-sm font-bold ${catalogSource === 'product' ? 'bg-white text-emerald-700 shadow' : 'text-slate-500'}`}>Escolher produtos</button>
              </div>

              {catalogSource === 'category' ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="text-xs font-bold text-slate-600">Categoria
                    <select value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setItems([]); }} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </label>
                  <div>
                    <p className="text-xs font-bold text-slate-600">Quantidade</p>
                    <div className="mt-1 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
                      <button type="button" onClick={() => { setFullCategory(true); setItems([]); }} className={`rounded-md px-2 py-1.5 text-xs font-bold ${fullCategory ? 'bg-white text-emerald-700 shadow' : 'text-slate-500'}`}>Categoria completa</button>
                      <button type="button" onClick={() => { setFullCategory(false); setItems([]); }} className={`rounded-md px-2 py-1.5 text-xs font-bold ${!fullCategory ? 'bg-white text-blue-700 shadow' : 'text-slate-500'}`}>Definir quantidade</button>
                    </div>
                  </div>
                  {!fullCategory && <label className="text-xs font-bold text-slate-600">Produtos por dia
                    <input type="number" min={1} max={80} value={dailyLimit} onChange={(event) => { setDailyLimit(Math.max(1, Math.min(80, Number(event.target.value) || 1))); setItems([]); }} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  </label>}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="relative block">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Buscar produto no catálogo" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm" />
                  </label>
                  <div className="flex gap-2">
                    <select value={pendingProductId} onChange={(event) => setPendingProductId(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <option value="">Selecione um produto</option>
                      {selectableCatalogProducts.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                    </select>
                    <button type="button" onClick={addCatalogProduct} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold"><Plus className="h-4 w-4" /> Adicionar</button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedCatalogProducts.map((product) => (
                      <button key={product.id} type="button" onClick={() => { setSelectedCatalogProducts((current) => current.filter((item) => item.id !== product.id)); setItems([]); }} className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700" title="Remover produto">
                        {product.name} ×
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="mb-2 text-xs font-bold text-slate-600">Preço na mídia</p>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                  <button type="button" onClick={() => { setIncludePrice(true); setItems([]); }} className={`rounded-lg py-2 text-sm font-bold ${includePrice ? 'bg-white text-emerald-700 shadow' : 'text-slate-500'}`}>Com preço</button>
                  <button type="button" onClick={() => { setIncludePrice(false); setItems([]); }} className={`rounded-lg py-2 text-sm font-bold ${!includePrice ? 'bg-white text-blue-700 shadow' : 'text-slate-500'}`}>Sem preço</button>
                </div>
              </div>
              <label className="block text-xs font-bold text-slate-600">Intervalo entre produtos (minutos)
                <input type="number" min={1} max={1440} value={productIntervalMinutes} onChange={(event) => { setProductIntervalMinutes(Math.max(1, Math.min(1440, Number(event.target.value) || 1))); setItems([]); }} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <button type="button" onClick={previewCatalog} disabled={catalogLoading || (catalogSource === 'product' && !selectedCatalogProducts.length)} className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">
                {catalogLoading ? 'Carregando catálogo...' : 'Carregar mídias do catálogo'}
              </button>
            </div>
          ) : mode === 'whatsapp_campaign' ? (
            <div className="space-y-3">
              <div>
                <p className="mb-2 text-xs font-bold text-slate-600">Preço na mídia</p>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => { setIncludePrice(true); setItems([]); }}
                    className={`rounded-lg py-2 text-sm font-bold ${includePrice ? 'bg-white text-emerald-700 shadow' : 'text-slate-500'}`}
                  >
                    Com preço
                  </button>
                  <button
                    type="button"
                    onClick={() => { setIncludePrice(false); setItems([]); }}
                    className={`rounded-lg py-2 text-sm font-bold ${!includePrice ? 'bg-white text-blue-700 shadow' : 'text-slate-500'}`}
                  >
                    Sem preço
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {includePrice ? 'Usa a arte de marketing com o valor cadastrado.' : 'Usa a imagem limpa do produto, sem o cartão de preço.'}
                </p>
              </div>
              <div className="flex gap-2">
                <select value={campaignId} onChange={(event) => { setCampaignId(event.target.value); setItems([]); }} className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-sm">
                  {campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
                </select>
                <button onClick={() => void previewCampaign()} disabled={busy || !campaignId} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-bold disabled:opacity-50">Ver conteúdo</button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-dashed border-slate-300 p-4">
              <label className="flex items-center justify-center gap-2 py-3 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer text-sm font-bold text-slate-700">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Enviar imagens ou vídeos 9:16
                <input type="file" multiple accept="image/jpeg,image/png,video/mp4" className="hidden" onChange={(event) => void handleFiles(event.target.files)} />
              </label>
              <div className="grid md:grid-cols-[1fr_auto] gap-2">
                <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="ou cole uma URL pública HTTPS" className="border border-slate-200 rounded-lg px-3 py-2 text-sm" />
                <button onClick={addUrl} className="px-3 py-2 border border-slate-200 rounded-lg text-sm font-bold flex items-center gap-1"><Plus className="w-4 h-4" /> Adicionar</button>
              </div>
              <textarea value={caption} onChange={(event) => setCaption(event.target.value)} rows={2} placeholder="Legenda opcional (usada no Status do WhatsApp)" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
              <p className="text-[11px] text-slate-500">Para o Instagram, imagens são preparadas automaticamente em JPEG 1080 × 1920 sem cortar a arte.</p>
            </div>
          )}

          {isTables && !!items.length && <h3 className="text-sm font-black text-slate-800">Prévia das tabelas · {items.length} arte(s)</h3>}
          <div className={isTables ? 'grid gap-4 md:grid-cols-2 xl:grid-cols-3' : 'space-y-2'}>
            {mode === 'phone_price_list' ? items.map((item, index) => (
              <figure key={`${item.mediaUrl}-${index}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <img src={toBrowserSafeMediaUrl(item.mediaUrl)} alt={item.label || `Tabela de celulares ${index + 1}`} loading="lazy" onError={() => removeUnavailableMedia(item)} className="mx-auto w-full max-w-[432px] rounded-lg object-contain" />
                <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-bold text-slate-700">{index + 1}. {item.label || 'Tabela de celulares'}</span>
                  <a href={toBrowserSafeMediaUrl(item.mediaUrl)} target="_blank" rel="noopener noreferrer" className="font-bold text-violet-700 underline">Abrir arte para baixar</a>
                </figcaption>
              </figure>
            )) : items.map((item, index) => (
              <div key={`${item.mediaUrl}-${index}`} className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50">
                <div className="h-16 w-12 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-white">
                  {item.mediaType === 'video' ? (
                    <video
                      src={toBrowserSafeMediaUrl(item.mediaUrl)}
                      muted
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(event) => {
                        try { event.currentTarget.currentTime = Math.min(0.1, event.currentTarget.duration || 0.1); } catch {}
                      }}
                      onError={() => removeUnavailableMedia(item)}
                      className="h-full w-full object-cover"
                      aria-label={`Prévia de ${item.label || `vídeo ${index + 1}`}`}
                    />
                  ) : (
                    <img src={toBrowserSafeMediaUrl(item.mediaUrl)} alt={item.label || `Mídia ${index + 1}`} loading="lazy" onError={() => removeUnavailableMedia(item)} className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="min-w-0 flex-1"><p className="text-sm font-bold text-slate-700 truncate">{index + 1}. {item.label || item.mediaUrl}</p><p className="text-[11px] text-slate-400 truncate">{item.mediaUrl}</p></div>
                {mode === 'standalone' && <button onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="p-1.5 text-red-500"><Trash2 className="w-4 h-4" /></button>}
              </div>
            ))}
            {!items.length && <p className="text-sm text-center text-slate-400 py-4">{isTables ? 'Nenhuma tabela disponível para a seleção atual.' : 'Nenhuma mídia selecionada.'}</p>}
          </div>

          {isTables && <button type="button" aria-expanded={showTableSchedule} onClick={() => setShowTableSchedule(current => !current)} className="rounded-xl border border-violet-200 px-4 py-3 text-sm font-bold text-violet-700 hover:bg-violet-50">{showTableSchedule ? 'Fechar opções de agendamento' : 'Agendar estas tabelas'}</button>}
          {isTables && showTableSchedule && <div className="space-y-4">{schedulingControls}</div>}
          {(!isTables || showTableSchedule) && <>
          <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-950">
            <p className="font-black">Resumo do lote</p>
            <p className="mt-1">{selectedDates.length} dia(s) × {items.length} mídia(s) × {destinations.length} canal(is) = <strong>{expectedDeliveries} entregas</strong>.</p>
            <p className="mt-1 text-xs text-violet-700">Será criada apenas 1 solicitação na Central de Aprovações para todo o lote.</p>
          </div>
          <button onClick={() => void schedule()} disabled={busy || !items.length || (mode === 'phone_price_list' && !phoneBrands.length) || !destinations.length} className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black flex items-center justify-center gap-2 disabled:opacity-50"><Send className="w-4 h-4" /> Solicitar 1 aprovação ({expectedDeliveries} entregas)</button>
          </>}
        </div>

        <div className="min-w-0">
          <h3 className="font-black text-slate-800 mb-3">Agendamentos</h3>
          <div className="space-y-3 max-h-[720px] overflow-y-auto pr-1">
            {schedules.map((scheduleRow) => (
              <div key={scheduleRow.id} className="min-w-0 rounded-xl border border-slate-200 p-4">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="font-bold text-slate-800">{scheduleRow.title}</p><p className="text-xs text-slate-500">{scheduleSummary(scheduleRow)}</p></div><span className="shrink-0 text-[10px] font-black uppercase px-2 py-1 rounded-full bg-slate-100 text-slate-600">{statusLabel(scheduleRow.status)}</span></div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-3 text-xs font-bold text-slate-600">{scheduleRow.destinations.includes('whatsapp') && <span className="inline-flex items-center gap-1 text-emerald-700"><MessageCircle className="w-4 h-4" /> WhatsApp</span>}{scheduleRow.destinations.includes('instagram') && <span className="inline-flex items-center gap-1 text-pink-700"><Instagram className="w-4 h-4" /> Instagram</span>}</div>
                {scheduleRow.last_error && <p className="mt-2 line-clamp-2 break-words rounded-md bg-red-50 px-2 py-1 text-xs text-red-700" title={scheduleRow.last_error}>{scheduleRow.last_error}</p>}
                {['pending_approval', 'approved', 'processing'].includes(scheduleRow.status) && <button onClick={() => void cancel(scheduleRow.id)} className="mt-3 text-xs font-bold text-red-600 hover:underline">Cancelar pendentes</button>}
                {(() => {
                  // whatsapp-status-reconcile-v1: Status do WhatsApp que não confirmaram, com conferência e reenvio
                  const problems = scheduleRow.items.flatMap((item) => item.deliveries
                    .filter((delivery) => delivery.destination === 'whatsapp' && (delivery.status === 'failed' || (delivery.status === 'pending' && delivery.status_check?.state === 'retried')))
                    .map((delivery) => ({ item, delivery })));
                  if (!problems.length) return null;
                  const checkLabel: Record<string, string> = { waiting: 'conferindo no WhatsApp…', retried: 'não saiu — reenvio na fila', gave_up: 'não saiu — limite de tentativas', unknown: 'não deu para conferir', published: 'conferido: publicado' };
                  // story-layout-v1: mostra 3 por lote; o resto fica atrás de "ver todos"
                  const expanded = !!expandedProblems[scheduleRow.id];
                  const visible = expanded ? problems : problems.slice(0, 3);
                  return (
                    <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-2">
                      <p className="text-[11px] font-bold text-amber-800">Status do WhatsApp sem confirmação ({problems.length})</p>
                      {visible.map(({ item, delivery }) => (
                        <div key={delivery.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
                          <span className="min-w-0 flex-1 truncate" title={delivery.error || ''}>
                            {item.media_type === 'video' ? 'Vídeo' : 'Imagem'} · {item.label || `mídia ${item.sequence_index + 1}`} · {delivery.attempt_count} tentativa(s)
                            {delivery.status_check ? ` · ${checkLabel[delivery.status_check.state] || delivery.status_check.state}` : delivery.status === 'pending' ? ' · na fila' : ''}
                          </span>
                          {delivery.status === 'failed' && (
                            <button onClick={() => void verifyDelivery(delivery.id)} disabled={verifying === delivery.id}
                              className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-bold text-emerald-700 border border-emerald-200 hover:bg-emerald-50 disabled:opacity-50"
                              title="Confere no WhatsApp se o Status saiu. Se não saiu, coloca o reenvio na fila.">
                              {verifying === delivery.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Conferir no WhatsApp
                            </button>
                          )}
                        </div>
                      ))}
                      {problems.length > 3 && (
                        <button type="button" onClick={() => setExpandedProblems((current) => ({ ...current, [scheduleRow.id]: !expanded }))}
                          className="text-[11px] font-bold text-amber-800 hover:underline">
                          {expanded ? 'Mostrar menos' : `Ver todos (${problems.length - 3} a mais)`}
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            ))}
            {!schedules.length && !loading && <p className="text-sm text-slate-400 text-center py-8">Nenhum agendamento automático ainda.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
