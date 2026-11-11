package com.iothub.sensor;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** lux = 1000 * ((1023 - ADC) / 1023)^2: cang sang thi gia tri cang cao. */
class LightLevelTest {

    private static BigDecimal lux(int adc) {
        return LightLevel.fromAdc(BigDecimal.valueOf(adc));
    }

    @Test
    void endpoints() {
        assertEquals(new BigDecimal("1000"), lux(0));   // sang nhat
        assertEquals(new BigDecimal("0"), lux(1023));   // toi hoan toan
    }

    @Test
    void typicalValues() {
        assertEquals(new BigDecimal("584"), lux(241));  // gia tri that do duoc trong phong
        assertEquals(new BigDecimal("499"), lux(300));
        assertEquals(new BigDecimal("14"), lux(900));
    }

    @Test
    void darkerMeansLowerLux() {
        assertTrue(lux(800).compareTo(lux(200)) < 0);
    }

    @Test
    void clampsOutOfRange() {
        assertEquals(new BigDecimal("1000"), lux(-5));
        assertEquals(new BigDecimal("0"), lux(2000));
    }

    @Test
    void legacyPercentMatchesAdcConversion() {
        // Du lieu cu luu % = (1023 - ADC) / 1023 * 100; doi sang lux phai ra cung ket qua voi fromAdc
        assertEquals(new BigDecimal("1000"), LightLevel.fromPercent(new BigDecimal("100")));
        assertEquals(new BigDecimal("0"), LightLevel.fromPercent(BigDecimal.ZERO));
        assertEquals(new BigDecimal("584"), LightLevel.fromPercent(new BigDecimal("76.44")));
    }
}
