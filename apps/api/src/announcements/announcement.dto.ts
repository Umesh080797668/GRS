import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateAnnouncementDto {
  /** Omit to send to the SDA's whole DS division. */
  @IsOptional() @IsUUID()
  gnId?: string;

  @IsString() @IsNotEmpty() @MaxLength(120)
  title: string;

  @IsString() @IsNotEmpty() @MaxLength(1000)
  body: string;
}
