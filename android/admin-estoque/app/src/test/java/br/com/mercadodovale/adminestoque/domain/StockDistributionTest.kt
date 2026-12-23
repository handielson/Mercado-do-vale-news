package br.com.mercadodovale.adminestoque.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StockDistributionTest {
    private fun src(id: String, name: String, qty: Int) =
        StockLocationContent("p1", "Mouse", "LEY-181F", null, qty, 0, qty, "dep", id, name)

    private val loja = StockLocationBox("loja", "dl", "Estoque Geral", "ESTOQUE-GERAL", null, isDefault = true)
    private val c19 = StockLocationBox("c19", "dd", "Caixa 19", "CAIXA-19", null)
    private val ent = StockLocationBox("ent", "dd", "Entrada / Conferencia", "ENTRADA-CONFERENCIA", null)

    @Test fun origemEhAEntrada() {
        val fontes = listOf(src("c19", "Caixa 19", 2), src("ent", "Entrada / Conferencia", 5))
        assertEquals("ent", StockDistribution.defaultOrigin(fontes)?.locationId)
        assertNull(StockDistribution.defaultOrigin(listOf(src("c19", "Caixa 19", 2), src("c20", "Caixa 20", 1))))
    }

    @Test fun sugereLojaPrimeiroDepoisAsCaixasDoProduto() {
        val fontes = listOf(src("ent", "Entrada / Conferencia", 5), src("c19", "Caixa 19", 2))
        val s = StockDistribution.suggestions(fontes[0], fontes, listOf(ent, c19, loja))
        assertEquals(listOf("loja", "c19"), s.map { it.id })
    }

    // origem-bancada-v1 (22/12/2026): CBA-24 saiu de "Estoque Geral" para "Estoque Geral" (loja repetida no cadastro)
    @Test fun lojaRepetidaNaoEhDestinoEACaixaVemPrimeiro() {
        val copia = src("copia", "Estoque Geral", 2).copy(depositName = "Loja Principal")
        val caixa = src("c30", "Caixa 30", 3).copy(depositName = "Deposito")
        val real = src("loja", "Estoque Geral", 4).copy(depositName = "Loja Principal")
        assertEquals(listOf("c30"), StockDistribution.suggestions(copia, listOf(copia, caixa, real), listOf(c19, loja)).map { it.id })
        assertEquals(listOf("loja", "copia"), StockDistribution.suggestions(caixa, listOf(copia, caixa), listOf(c19, loja)).map { it.id })
        assertEquals(listOf("c30", "copia"), StockDistribution.boxesFirst(listOf(copia, caixa)).map { it.locationId })
        assertEquals("Deposito · Caixa 30", caixa.placeName)
        assertEquals("Caixa 19", src("c19", "Caixa 19", 1).placeName)
    }

    // cards-bancada-v1 (22/12/2026): ao bipar, a origem é a caixa com mais saldo e a loja é o primeiro card
    @Test fun bancadaAbreNaCaixaComMaisSaldoEMostraALojaPrimeiro() {
        val fontes = listOf(src("loja", "Estoque Geral", 9), src("c19", "Caixa 19", 2), src("c30", "Caixa 30", 3))
        assertEquals("c30", StockDistribution.stationOrigin(fontes)?.locationId)
        assertEquals("ent", StockDistribution.stationOrigin(fontes + src("ent", "Entrada / Conferencia", 1))?.locationId)
        assertEquals("loja", StockDistribution.stationOrigin(fontes.take(1))?.locationId)
        assertNull(StockDistribution.stationOrigin(emptyList()))
        assertEquals(listOf("loja", "c19", "ent"), StockDistribution.stationOrder(listOf(ent, c19, loja), setOf("c19")).map { it.id })
    }

    // qtd-digitada-v1 (23/12/2026)
    @Test fun quantidadeDigitadaNaoAceitaCodigoDeBarras() {
        assertEquals(0, StockDistribution.typedQuantity(""))
        assertEquals(12, StockDistribution.typedQuantity("12"))
        assertNull(StockDistribution.typedQuantity("7898605600984"))
        assertTrue(StockDistribution.validate(10, mapOf("a" to 8, "b" to 3))!!.contains("passa"))
    }

    @Test fun lojaSemMarcaDePadraoEhOEstoqueGeral() {
        val semMarca = loja.copy(isDefault = false)
        assertEquals("loja", StockDistribution.loja(listOf(c19, semMarca))?.id)
    }

    @Test fun somaNaoPassaDoDisponivel() {
        assertNull(StockDistribution.validate(5, mapOf("loja" to 3, "c19" to 2)))
        assertTrue(StockDistribution.validate(5, mapOf("loja" to 4, "c19" to 2))!!.contains("passa"))
        assertTrue(StockDistribution.validate(5, mapOf("loja" to 0))!!.contains("pelo menos"))
        assertEquals(listOf("loja" to 3), StockDistribution.plan(linkedMapOf("loja" to 3, "c19" to 0)))
    }
}
