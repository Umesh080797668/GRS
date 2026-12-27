import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateAnnouncementDto {
  /** Omit to send to the SDA's whole DS division. */
  @ApiProperty({ required: false, type: String })
  @IsOptional() @IsUUID()
  gnId?: string;

  @ApiProperty({ type: String })
  @IsString() @IsNotEmpty() @MaxLength(120)
  title: string;

  @ApiProperty({ type: String })
  @IsString() @IsNotEmpty() @MaxLength(1000)
  body: string;
}
