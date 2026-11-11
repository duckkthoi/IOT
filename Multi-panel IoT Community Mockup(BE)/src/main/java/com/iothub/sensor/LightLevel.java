package com.iothub.sensor;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Quy doi gia tri ADC tho cua module quang tro (LDR) sang do roi (lux) UOC LUONG.
 * <p>
 * Module LDR tren mach cho ADC CANG CAO KHI CANG TOI (A0 cua ESP8266: 0..1023), nguoc voi truc giac.
 * Goi f = (1023 - ADC) / 1023 (0 = toi hoan toan, 1 = sang nhat), lux = 1000 * f^2.
 * Binh phuong de gan voi dac tuyen phi tuyen cua LDR: phong toi thay doi it, gan nguon sang tang nhanh.
 * Moc tham khao: ADC 1023 -> 0 lux (toi), ADC ~300 -> ~500 lux (phong lam viec), ADC 0 -> 1000 lux.
 * Chua hieu chuan bang may do lux, chi la gia tri hop ly de hien thi.
 */
public final class LightLevel {

    /** ADC 10 bit cua ESP8266. */
    public static final int ADC_MAX = 1023;

    /** Do roi ung voi ADC = 0 (sang nhat ma module do duoc). */
    public static final int LUX_MAX = 1000;

    /** Don vi luu trong bang sensors cho LIGHT-01 sau khi quy doi. */
    public static final String UNIT = "lux";

    /** Don vi cu (muc sang %) - chi dung de nhan biet du lieu can chuyen doi. */
    public static final String LEGACY_PERCENT_UNIT = "%";

    /** Don vi firmware ghi kem khi gui gia tri tho. */
    public static final String RAW_UNIT = "ADC";

    private LightLevel() {
    }

    /** ADC (0..1023, ngoai khoang se bi kep) -> lux lam tron so nguyen. */
    public static BigDecimal fromAdc(BigDecimal adc) {
        BigDecimal max = BigDecimal.valueOf(ADC_MAX);
        BigDecimal clamped = adc.max(BigDecimal.ZERO).min(max);
        double fraction = max.subtract(clamped).doubleValue() / ADC_MAX;
        return toLux(fraction);
    }

    /** Muc sang % cu (0..100) -> lux, dung cho viec chuyen doi du lieu da luu. */
    public static BigDecimal fromPercent(BigDecimal percent) {
        double fraction = Math.max(0, Math.min(100, percent.doubleValue())) / 100.0;
        return toLux(fraction);
    }

    private static BigDecimal toLux(double fraction) {
        return BigDecimal.valueOf(LUX_MAX * fraction * fraction).setScale(0, RoundingMode.HALF_UP);
    }
}
