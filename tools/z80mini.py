"""Minimal Z80 interpreter used only to run the ROM's DAC decoder."""


class Z80:
    def __init__(self, mem):
        self.m = mem
        self.a = self.f = self.b = self.c = self.d = self.e = self.h = self.l = 0
        self.a_ = self.f_ = self.b_ = self.c_ = self.d_ = self.e_ = self.h_ = self.l_ = 0
        self.sp = 0x2000
        self.pc = 0
        self.dac = []
        self.fm_reg = 0
        self.steps = 0

    def rb(self, addr):
        addr &= 0xFFFF
        if addr in (0x4000, 0x4002):
            return 0x01
        return self.m[addr]

    def wb(self, addr, val):
        addr &= 0xFFFF
        val &= 0xFF
        if addr in (0x4000, 0x4002):
            self.fm_reg = val
            return
        if addr in (0x4001, 0x4003):
            if self.fm_reg == 0x2A:
                self.dac.append(val)
            return
        self.m[addr] = val

    def exx(self):
        self.b, self.b_ = self.b_, self.b
        self.c, self.c_ = self.c_, self.c
        self.d, self.d_ = self.d_, self.d
        self.e, self.e_ = self.e_, self.e
        self.h, self.h_ = self.h_, self.h
        self.l, self.l_ = self.l_, self.l

    def exaf(self):
        self.a, self.a_ = self.a_, self.a
        self.f, self.f_ = self.f_, self.f

    def step(self):
        self.steps += 1
        pc = self.pc
        op = self.m[pc]
        self.pc = (pc + 1) & 0xFFFF

        def imm():
            v = self.m[self.pc]
            self.pc = (self.pc + 1) & 0xFFFF
            return v

        def imm16():
            lo = imm()
            hi = imm()
            return lo | (hi << 8)

        if op == 0x00:
            return
        if op == 0x08:
            self.exaf()
            return
        if op == 0xD9:
            self.exx()
            return
        if op == 0xC9:
            lo = self.rb(self.sp)
            hi = self.rb(self.sp + 1)
            self.sp = (self.sp + 2) & 0xFFFF
            self.pc = lo | (hi << 8)
            return
        if op in (0xF3, 0xFB):
            return
        if op == 0x1A:
            self.a = self.rb((self.d << 8) | self.e)
            return
        if op == 0x77:
            self.wb((self.h << 8) | self.l, self.a)
            return
        if op == 0x70:
            self.wb((self.h << 8) | self.l, self.b)
            return
        if op == 0x7E:
            self.a = self.rb((self.h << 8) | self.l)
            return
        if op == 0x36:
            self.wb((self.h << 8) | self.l, imm())
            return
        if op == 0x3E:
            self.a = imm()
            return
        if op == 0x06:
            self.b = imm()
            return
        if op == 0x0E:
            self.c = imm()
            return
        if op == 0x16:
            self.d = imm()
            return
        if op == 0x1E:
            self.e = imm()
            return
        if op == 0x26:
            self.h = imm()
            return
        if op == 0x2E:
            self.l = imm()
            return
        if op == 0x21:
            v = imm16()
            self.l = v & 0xFF
            self.h = v >> 8
            return
        if op == 0x11:
            v = imm16()
            self.e = v & 0xFF
            self.d = v >> 8
            return
        if op == 0x01:
            v = imm16()
            self.c = v & 0xFF
            self.b = v >> 8
            return
        if op == 0x31:
            self.sp = imm16()
            return
        if op == 0x32:
            self.wb(imm16(), self.a)
            return
        if op == 0x3A:
            self.a = self.rb(imm16())
            return
        if op == 0x22:
            addr = imm16()
            self.wb(addr, self.l)
            self.wb(addr + 1, self.h)
            return
        if op == 0x2A:
            addr = imm16()
            self.l = self.rb(addr)
            self.h = self.rb(addr + 1)
            return
        if op == 0x3C:
            self.a = (self.a + 1) & 0xFF
            return
        if op == 0x3D:
            self.a = (self.a - 1) & 0xFF
            return
        if op == 0x04:
            self.b = (self.b + 1) & 0xFF
            return
        if op == 0x05:
            self.b = (self.b - 1) & 0xFF
            return
        if op == 0x0C:
            self.c = (self.c + 1) & 0xFF
            return
        if op == 0x0D:
            self.c = (self.c - 1) & 0xFF
            return
        if op == 0x14:
            self.d = (self.d + 1) & 0xFF
            return
        if op == 0x15:
            self.d = (self.d - 1) & 0xFF
            return
        if op == 0x1C:
            self.e = (self.e + 1) & 0xFF
            return
        if op == 0x1D:
            self.e = (self.e - 1) & 0xFF
            return
        if op == 0x24:
            self.h = (self.h + 1) & 0xFF
            return
        if op == 0x25:
            self.h = (self.h - 1) & 0xFF
            return
        if op == 0x2C:
            self.l = (self.l + 1) & 0xFF
            return
        if op == 0x2D:
            self.l = (self.l - 1) & 0xFF
            return
        if op == 0x23:
            v = ((self.h << 8) | self.l) + 1
            self.l = v & 0xFF
            self.h = (v >> 8) & 0xFF
            return
        if op == 0x13:
            v = ((self.d << 8) | self.e) + 1
            self.e = v & 0xFF
            self.d = (v >> 8) & 0xFF
            return
        if op == 0xE6:
            self.a &= imm()
            return
        if op == 0xF6:
            self.a |= imm()
            return
        if op == 0xFE:
            v = imm()
            r = (self.a - v) & 0xFF
            self.f = (0x40 if r == 0 else 0) | (0x01 if self.a < v else 0)
            return
        if op == 0xC6:
            self.a = (self.a + imm()) & 0xFF
            return
        if op == 0x81:
            self.a = (self.a + self.c) & 0xFF
            return
        if op == 0x86:
            self.a = (self.a + self.rb((self.h << 8) | self.l)) & 0xFF
            return
        if op == 0x4F:
            self.c = self.a
            return
        if op == 0x47:
            self.b = self.a
            return
        if op == 0x57:
            self.d = self.a
            return
        if op == 0x5F:
            self.e = self.a
            return
        if op == 0x67:
            self.h = self.a
            return
        if op == 0x6F:
            self.l = self.a
            return
        if op == 0x78:
            self.a = self.b
            return
        if op == 0x79:
            self.a = self.c
            return
        if op == 0x7A:
            self.a = self.d
            return
        if op == 0x7B:
            self.a = self.e
            return
        if op == 0x7C:
            self.a = self.h
            return
        if op == 0x7D:
            self.a = self.l
            return
        if op == 0x07:
            c = self.a >> 7
            self.a = ((self.a << 1) | c) & 0xFF
            return
        if op == 0x0F:
            c = self.a & 1
            self.a = ((self.a >> 1) | (c << 7)) & 0xFF
            return
        if op == 0x17:
            c = 1 if (self.f & 1) else 0
            newc = self.a >> 7
            self.a = ((self.a << 1) | c) & 0xFF
            self.f = (self.f & ~1) | newc
            return
        if op == 0x1F:
            c = 1 if (self.f & 1) else 0
            newc = self.a & 1
            self.a = ((self.a >> 1) | (c << 7)) & 0xFF
            self.f = (self.f & ~1) | newc
            return
        if op == 0x18:
            off = imm()
            if off >= 128:
                off -= 256
            self.pc = (self.pc + off) & 0xFFFF
            return
        if op == 0x20:
            off = imm()
            if off >= 128:
                off -= 256
            if (self.f & 0x40) == 0:
                self.pc = (self.pc + off) & 0xFFFF
            return
        if op == 0x28:
            off = imm()
            if off >= 128:
                off -= 256
            if (self.f & 0x40) != 0:
                self.pc = (self.pc + off) & 0xFFFF
            return
        if op == 0x30:
            off = imm()
            if off >= 128:
                off -= 256
            if (self.f & 1) == 0:
                self.pc = (self.pc + off) & 0xFFFF
            return
        if op == 0x38:
            off = imm()
            if off >= 128:
                off -= 256
            if (self.f & 1) != 0:
                self.pc = (self.pc + off) & 0xFFFF
            return
        if op == 0xC3:
            self.pc = imm16()
            return
        if op == 0xCA:
            addr = imm16()
            if (self.f & 0x40) != 0:
                self.pc = addr
            return
        if op == 0xC2:
            addr = imm16()
            if (self.f & 0x40) == 0:
                self.pc = addr
            return
        if op == 0xCB:
            cb = imm()
            if cb == 0x46:
                v = self.rb((self.h << 8) | self.l)
                self.f = (self.f & 1) | (0x40 if (v & 1) == 0 else 0)
                return
            if cb == 0x7F:
                self.f = (self.f & 1) | (0x40 if (self.a & 0x80) == 0 else 0)
                return
            raise RuntimeError(f"CB {cb:02X} at {pc:04X}")
        if op == 0xDD:
            dd = imm()
            if dd == 0x21:
                imm16()
                return
            if dd == 0xCB:
                imm()
                imm()
                return
            raise RuntimeError(f"DD {dd:02X} at {pc:04X}")
        raise RuntimeError(f"op {op:02X} at {pc:04X}")
