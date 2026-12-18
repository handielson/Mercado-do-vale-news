'use strict';
// shopee-entrega-direta-v1 (18/12/2026, dono: "temos agora o serviço de entrega direta na shopee, então preciso colocar na
// automação a impressão da etiqueta"). O pedido 26121873C8BS25 (canal 90022 "Entrega Direta") parou em "Preparar envio":
// a automação sempre mandava dropoff (levar ao ponto) e a Shopee respondia "This order does not support ship with dropoff".
// Agora o modo vem da própria Shopee (get_shipping_parameter → info_needed):
//  - dropoff (Correios): igual a antes, dropoff {};
//  - pickup (Entrega Direta: a Shopee busca na loja): endereço de coleta + horário recomendado/primeiro;
//  - non_integrated (rastreio próprio): não dá para automatizar, volta erro claro.
// Sem resposta da Shopee: comportamento antigo (dropoff).

function flags(addr) { return Array.isArray(addr?.address_flag) ? addr.address_flag : []; }

function escolherModoEnvio(resp) {
  if (!resp || typeof resp !== 'object') return { modo: 'dropoff', payload: { dropoff: {} }, semParametro: true };
  const need = resp.info_needed || {};
  if (Array.isArray(need.dropoff)) return { modo: 'dropoff', payload: { dropoff: {} } };
  if (Array.isArray(need.pickup)) {
    const lista = Array.isArray(resp.pickup?.address_list) ? resp.pickup.address_list : [];
    const addr = lista.find((a) => flags(a).includes('pickup_address'))
      || lista.find((a) => flags(a).includes('default_address')) || lista[0];
    if (!addr?.address_id) {
      return { error: 'ship_order_pickup_sem_endereco', message: 'A Shopee pede coleta (Entrega Direta), mas não informou o endereço de coleta da loja. Confira o endereço de coleta no Seller Centre.' };
    }
    const slots = (Array.isArray(addr.time_slot_list) ? addr.time_slot_list : []).filter((s) => s && s.pickup_time_id);
    const slot = slots.find((s) => Array.isArray(s.flags) && s.flags.includes('recommended')) || slots[0];
    if (need.pickup.includes('pickup_time_id') && !slot) {
      return { error: 'ship_order_pickup_sem_horario', message: 'A Shopee pede coleta (Entrega Direta), mas não há horário de coleta disponível agora. A automação tenta de novo.' };
    }
    return { modo: 'pickup', payload: { pickup: { address_id: addr.address_id, ...(slot ? { pickup_time_id: String(slot.pickup_time_id) } : {}) } } };
  }
  if (Array.isArray(need.non_integrated)) {
    return { error: 'ship_order_non_integrated', message: 'Este envio pede rastreio próprio (logística não integrada). Prepare o envio pelo Seller Centre.' };
  }
  return { modo: 'dropoff', payload: { dropoff: {} } };
}

module.exports = { escolherModoEnvio };
