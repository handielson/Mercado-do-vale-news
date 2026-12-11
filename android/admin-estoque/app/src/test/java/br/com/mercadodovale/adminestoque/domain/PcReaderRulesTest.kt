package br.com.mercadodovale.adminestoque.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PcReaderRulesTest {
    @Test fun imeiEGtin() {
        assertTrue(PcReaderRules.isValidImei("355811588479221"))
        assertTrue(PcReaderRules.isValidImei("359520828479224"))
        assertTrue(!PcReaderRules.isValidImei("355811588479222"))
        assertTrue(PcReaderRules.isValidGtin("7892509144759"))
    }

    @Test fun codigosCaemNaOrdemCerta() {
        val out = PcReaderRules.fillFromBarcodes(listOf("7892509144759", "355811588479221", "R5CY12ABCDE", "359520828479224", "355811588479221"))
        assertEquals("355811588479221", out[PcReaderRole.IMEI1])
        assertEquals("359520828479224", out[PcReaderRole.IMEI2])
        assertEquals("R5CY12ABCDE", out[PcReaderRole.SERIAL])
        assertEquals("7892509144759", out[PcReaderRole.EAN])
        assertNull(PcReaderRules.roleFor("https://x.com/a b", emptyMap()))
    }

    @Test fun textoPeloRotulo() {
        val texto = """
            SM-A175F/DS
            IMEI 2: 35952 08284 79224
            IMEI 1: 355811588479221
            S/N: R5CY12ABCDE
            7892509144759
        """.trimIndent()
        val out = PcReaderRules.fillFromText(texto)
        assertEquals("355811588479221", out[PcReaderRole.IMEI1])
        assertEquals("359520828479224", out[PcReaderRole.IMEI2])
        assertEquals("R5CY12ABCDE", out[PcReaderRole.SERIAL])
        assertEquals("7892509144759", out[PcReaderRole.EAN])
    }

    @Test fun textoComOcrTrocandoLetraERotuloNaLinhaDeCima() {
        val out = PcReaderRules.fillFromText("IMEI(SIM1)\n3558115884792Z1\nIMEI(SIM2)\n359520828479224")
        assertEquals("355811588479221", out[PcReaderRole.IMEI1])
        assertEquals("359520828479224", out[PcReaderRole.IMEI2])
    }

    @Test fun textoNaoSobrescreveCodigoDeBarras() {
        val start = mapOf(PcReaderRole.IMEI1 to "359520828479224")
        val out = PcReaderRules.fillFromText("IMEI 1: 355811588479221", start)
        assertEquals("359520828479224", out[PcReaderRole.IMEI1])
        assertEquals("355811588479221", out[PcReaderRole.IMEI2])
        assertEquals(mapOf("imei1" to "359520828479224", "imei2" to "355811588479221"), PcReaderRules.payload(out))
    }
}
